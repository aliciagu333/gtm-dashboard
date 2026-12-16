/**
 * The Owner's draft actions (BP-07 interaction contract): DRAFT.regenerate, DRAFT.anyway,
 * DRAFT.option, DRAFT.ack (Tier 1: "Keep as is" on an Unverified chip, audited), DRAFT.why, and
 * the autosaved edit. Every state change goes through runAction (Owner only, D118) and every
 * action accepts only the fields it needs (SEC-09): extra role / workspace / approval fields are
 * a typed "invalid" and change nothing.
 *
 * Storage (DATA_MODEL §3c): a step's text lives in message_bodies (newest version wins). The
 * sentence each claim backs is kept in message_bodies.claim_ids as "<sentence>:<claim id>" so the
 * chips survive a reload; an edited sentence keeps its claims only while its text is unchanged.
 * unverified_ack_by holds who kept which Unverified sentences: {"by":"owner","sentences":[0]}.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext } from "../db/action";
import { nowMs } from "../clock";
import { modelForTier } from "../ai/registry";
import { getCapUsd, localDay, spentOnDay, formatUsd } from "../cost/reservation";
import { evidenceStrength } from "../evidence/strength";
import { draftInputCards } from "../evidence/cards";
import { renderFooter, FOOTER_RULE } from "../compliance/footer";
import { loadWriterCards, STAGE_SKELETONS, type AgentCall, type DraftedSequence, type Stage, type WriterInput } from "../agents/writer";
import { draftAndReview } from "../agents/reviewer";
import { WRITER_PROMPT_VERSION, WRITER_TIER } from "../agents/prompts";
import { sentenceChips, unverifiedSentences, type Chip, type DraftDocLike, type CardLike } from "./claims";
import { countWords, wordLimitFor } from "./words";
import { saveSequence } from "./store";
import { getVoiceProfile } from "../voice/profile";

export type DraftActionResult<T = object> = ({ ok: true } & T) | { ok: false; code: string; message: string };

/** What one regenerate is reserved at before it may start (writer + reviewer, worst case). */
export const DRAFT_RESERVE_USD = 0.25;
/** The unsubscribe link is per recipient; the token is filled in when the message is built (BP-12b). */
export const UNSUBSCRIBE_TEMPLATE = "https://gtm-dashboard.pages.dev/u/TOKEN";

/** The founder's proof items (case studies with permission) arrive with their own prompt; none yet. */
const FOUNDER_PROOF: { id: string; customer: string; permission: string }[] = [];

const INVALID = "That input isn't valid.";
const FORBIDDEN = "You don't have permission to do that.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function strict(input: unknown, required: string[], optional: string[] = []): Record<string, unknown> | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  const allowed = new Set([...required, ...optional]);
  for (const k of Object.keys(o)) if (!allowed.has(k)) return null;
  for (const k of required) if (!(k in o)) return null;
  return o;
}

// ---------------------------------------------------------------------------------------
// Body text <-> the E3 shape (greeting, sentences, signoff, footer)
// ---------------------------------------------------------------------------------------
export function splitSentences(text: string): string[] {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return [];
  const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (Seg) {
    return [...new Seg("en", { granularity: "sentence" }).segment(flat)].map((s) => s.segment.trim()).filter(Boolean);
  }
  return flat.split(/(?<=[.!?])\s+/).filter(Boolean);
}

export interface ParsedBody {
  greeting: string;
  sentences: string[];
  signoff: string;
  footer: string;
}

const looksGreeting = (p: string) => !p.includes("\n") && p.length <= 60 && /[,:!]$/.test(p.trim());
const looksSignoff = (p: string) => p.length <= 80 && countWords(p) <= 6 && !/[.?!]$/.test(p.trim().split("\n")[0]);

export function parseBody(body: string): ParsedBody {
  const paras = body.replace(/\r\n?/g, "\n").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const fIdx = paras.findIndex((p) => p.startsWith(FOOTER_RULE));
  const footer = fIdx >= 0 ? paras.slice(fIdx).join("\n\n") : "";
  const main = fIdx >= 0 ? paras.slice(0, fIdx) : paras;
  let greeting = "";
  let signoff = "";
  if (main.length > 1 && looksGreeting(main[0])) greeting = main.shift()!;
  if (main.length > 1 && looksSignoff(main[main.length - 1])) signoff = main.pop()!;
  return { greeting, sentences: main.flatMap(splitSentences), signoff, footer };
}

export function composeBody(p: { greeting: string; sentences: string[]; signoff: string; footer: string }): string {
  return [p.greeting, p.sentences.join(" "), p.signoff, p.footer].filter((x) => x && x.trim()).join("\n\n");
}

/** "<i>:<id>" per (sentence, claim). */
export const encodeClaims = (perSentence: string[][]) => perSentence.flatMap((ids, i) => ids.map((id) => `${i}:${id}`));
export function decodeClaims(entries: string[], n: number): string[][] {
  const out: string[][] = Array.from({ length: n }, () => []);
  for (const e of entries ?? []) {
    const m = /^(\d+):(.+)$/.exec(e);
    if (m && Number(m[1]) < n) out[Number(m[1])].push(m[2]);
  }
  return out;
}

/** Aligns the writer's sentences onto the segmented body so each piece keeps its claims. */
function claimsForPieces(writer: { text: string; claim_ids: string[] }[], pieces: string[]): string[][] {
  const out: string[][] = pieces.map(() => []);
  let p = 0;
  for (const s of writer) {
    const target = s.text.replace(/\s+/g, " ").trim();
    let acc = "";
    while (p < pieces.length && acc.length < target.length) {
      out[p] = [...new Set([...out[p], ...s.claim_ids])];
      acc = acc ? `${acc} ${pieces[p]}` : pieces[p];
      p++;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Reading a draft
// ---------------------------------------------------------------------------------------
export interface DraftView {
  stepId: string;
  sequenceId: string;
  accountId: string;
  stepNo: number;
  dayOffset: number;
  /** Which email this is for its contact (1 = first touch); 0 for LinkedIn steps. */
  emailNo: number;
  channel: string;
  status: string;
  statusWords: string;
  label: string | null;
  subject: string;
  body: string;
  version: number;
  author: string;
  chosenOption: number | null;
  personName: string | null;
  greeting: string;
  sentences: { text: string; claimIds: string[]; chips: Chip[] }[];
  unverified: number[];
  acknowledged: number[];
  ackBy: string | null;
  problems: { code: string; message: string }[];
  runId: string | null;
  skeletonId: string | null;
}

const STATUS_WORDS: Record<string, string> = {
  draft: "Needs review",
  ready: "Needs review",
  approved: "Approved",
  scheduled: "Scheduled",
  sent: "Sent",
  cancelled: "Stopped",
  blocked: "Needs you",
  to_paste: "You send",
};

interface BodyRow {
  id: string;
  version: number;
  subject: string;
  body: string;
  author: string;
  claim_ids: string[];
  unverified_ack_by: string | null;
  agent_run_id: string | null;
  config_version: number | null;
}

async function newestBody(q: Db | PgClient, stepId: string): Promise<BodyRow | null> {
  const r = await q.query<BodyRow>(
    `select id, version, subject, body, author, claim_ids, unverified_ack_by, agent_run_id::text as agent_run_id, config_version
       from message_bodies where step_id = $1 order by version desc, created_at desc, id desc limit 1`,
    [stepId],
  );
  return r.rows[0] ?? null;
}

function parseAck(v: string | null): { by: string | null; sentences: number[] } {
  if (!v) return { by: null, sentences: [] };
  try {
    const o = JSON.parse(v) as { by?: unknown; sentences?: unknown };
    return { by: typeof o.by === "string" ? o.by : "owner", sentences: Array.isArray(o.sentences) ? o.sentences.filter((n): n is number => Number.isInteger(n)) : [] };
  } catch {
    return { by: v, sentences: [] };
  }
}

async function cardsForAccount(db: Db, ws: string, accountId: string): Promise<CardLike[]> {
  try {
    return await loadWriterCards(db, ws, accountId);
  } catch {
    return [];
  }
}

export async function getDraft(db: Db, stepId: string): Promise<DraftView | null> {
  if (typeof stepId !== "string" || !UUID.test(stepId)) return null;
  const st = await db.query<{
    id: string;
    sequence_id: string;
    account_id: string;
    workspace_id: string;
    person_id: string | null;
    step_no: number;
    day_offset: number;
    channel: string;
    status: string;
    chosen_option: number | null;
    label: string | null;
    skeleton_id: string | null;
    seq_run: string | null;
    person_name: string | null;
  }>(
    `select st.id, st.sequence_id, s.account_id, st.workspace_id, st.person_id, st.step_no, st.day_offset, st.channel, st.status,
            st.chosen_option, s.label, s.skeleton_id, s.agent_run_id::text as seq_run, p.name as person_name
       from sequence_steps st join sequences s on s.id = st.sequence_id
       left join people p on p.id = st.person_id
      where st.id = $1`,
    [stepId],
  );
  const step = st.rows[0];
  if (!step) return null;
  const body = await newestBody(db, stepId);
  if (!body) return null;
  const emailNo =
    step.channel === "email"
      ? Number(
          (
            await db.query<{ n: number }>(
              `select count(*)::int as n from sequence_steps where sequence_id = $1 and channel = 'email'
                  and person_id is not distinct from $2 and step_no <= $3`,
              [step.sequence_id, step.person_id, step.step_no],
            )
          ).rows[0].n,
        )
      : 0;
  const parsed = parseBody(body.body);
  const perSentence = decodeClaims(body.claim_ids, parsed.sentences.length);
  const cards = await cardsForAccount(db, step.workspace_id, step.account_id);
  const doc: DraftDocLike = {
    stage: "seed",
    account: step.account_id,
    subject: body.subject,
    greeting: parsed.greeting,
    sentences: parsed.sentences.map((text, i) => ({ text, claim_ids: perSentence[i] })),
    signoff: parsed.signoff,
    footer: parsed.footer,
    cards,
    stepNo: emailNo,
    channel: step.channel === "email" ? "email" : "linkedin_manual",
  };
  const chips = sentenceChips(doc, { nowMs: nowMs(), proof: FOUNDER_PROOF });
  const unverified = unverifiedSentences(doc, { proof: FOUNDER_PROOF });
  const ack = parseAck(body.unverified_ack_by);
  const problems: { code: string; message: string }[] = [];
  if (step.channel === "email") {
    const limit = wordLimitFor(emailNo);
    const words = countWords(parsed.sentences.join(" "));
    if (words > limit.max) problems.push({ code: "too_long", message: `Over ${limit.max} words (${words}). Shorten it before it can be ready.` });
    else if (words < limit.min) problems.push({ code: "too_short", message: `Under ${limit.min} words (${words}).` });
    if (!parsed.footer) problems.push({ code: "footer_missing", message: "The footer is missing." });
  }
  const open = unverified.filter((i) => !ack.sentences.includes(i));
  if (open.length) problems.push({ code: "unverified_fact", message: `${open.length} unverified ${open.length === 1 ? "fact" : "facts"}: add a source, edit it, or keep it as is.` });
  return {
    stepId,
    sequenceId: step.sequence_id,
    accountId: step.account_id,
    stepNo: Number(step.step_no),
    dayOffset: Number(step.day_offset),
    emailNo,
    channel: step.channel,
    status: step.status,
    statusWords: STATUS_WORDS[step.status] ?? step.status,
    label: step.label,
    subject: body.subject,
    body: body.body,
    version: Number(body.version),
    author: body.author,
    chosenOption: step.chosen_option === null ? null : Number(step.chosen_option),
    personName: step.person_name,
    greeting: parsed.greeting,
    sentences: parsed.sentences.map((text, i) => ({ text, claimIds: perSentence[i], chips: chips[i] ?? [] })),
    unverified,
    acknowledged: ack.sentences,
    ackBy: ack.by,
    problems,
    runId: body.agent_run_id ?? step.seq_run,
    skeletonId: step.skeleton_id,
  };
}

/** The live sequence's drafts for an account (the account page's draft list). */
export async function listAccountDrafts(db: Db, ws: string, accountId: string): Promise<{ label: string | null; drafts: DraftView[] } | null> {
  const s = await db.query<{ id: string; label: string | null }>(
    `select id, label from sequences where workspace_id = $1 and account_id = $2
        and status not in ('ended','superseded','cancelled') order by version desc limit 1`,
    [ws, accountId],
  );
  const seq = s.rows[0];
  if (!seq) return null;
  const steps = await db.query<{ id: string }>("select id from sequence_steps where sequence_id = $1 order by step_no", [seq.id]);
  const drafts: DraftView[] = [];
  for (const r of steps.rows) {
    const d = await getDraft(db, r.id);
    if (d) drafts.push(d);
  }
  return { label: seq.label, drafts };
}

// ---------------------------------------------------------------------------------------
// DRAFT.ack (Tier 1): "Keep as is" on an Unverified chip, audited (draft.unverified_ack)
// ---------------------------------------------------------------------------------------
export async function ackUnverified(db: Db, ctx: ActionContext, input: { stepId: string; sentence: number }): Promise<DraftActionResult<{ ackBy: string }>> {
  const o = strict(input, ["stepId", "sentence"]);
  if (!o || typeof o.stepId !== "string" || !UUID.test(o.stepId) || !Number.isInteger(o.sentence) || (o.sentence as number) < 0) {
    return { ok: false, code: "invalid", message: INVALID };
  }
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: FORBIDDEN };
  const stepId = o.stepId;
  const sentence = o.sentence as number;
  const d = await getDraft(db, stepId);
  if (!d) return { ok: false, code: "invalid", message: "That draft no longer exists." };
  if (!d.unverified.includes(sentence)) return { ok: false, code: "invalid", message: "That sentence isn't marked Unverified." };
  const by = ctx.actorId ?? ctx.role;
  const r = await runAction(db, ctx, {
    name: "draft.unverified_ack",
    idempotencyId: `draft.unverified_ack:${stepId}:${d.version}:${sentence}`,
    subject: `step:${stepId}`,
    run: async (tx) => {
      const body = await newestBody(tx, stepId);
      if (!body) throw new Error("draft body missing");
      const ack = parseAck(body.unverified_ack_by);
      const sentences = [...new Set([...ack.sentences, sentence])].sort((a, b) => a - b);
      await tx.query("update message_bodies set unverified_ack_by = $2 where id = $1", [body.id, JSON.stringify({ by, sentences })]);
    },
  });
  if (!r.ok) return r;
  return { ok: true, ackBy: by };
}

// ---------------------------------------------------------------------------------------
// Edits (autosaved; the word limit only blocks `ready`, never the save, UI-17/UI-56)
// ---------------------------------------------------------------------------------------
export const MAX_BODY_CHARS = 20_000;

export async function saveDraftEdit(db: Db, ctx: ActionContext, input: { stepId: string; body: string }): Promise<DraftActionResult<{ version: number }>> {
  const o = strict(input, ["stepId", "body"]);
  if (!o || typeof o.stepId !== "string" || !UUID.test(o.stepId) || typeof o.body !== "string" || o.body.length > MAX_BODY_CHARS) {
    return { ok: false, code: "invalid", message: INVALID };
  }
  const stepId = o.stepId;
  const text = o.body;
  const r = await runAction(db, ctx, {
    name: "draft.edit",
    idempotencyId: `draft.edit:${crypto.randomUUID()}`,
    subject: `step:${stepId}`,
    run: async (tx) => {
      const prev = await newestBody(tx, stepId);
      if (!prev) return null;
      if (prev.body === text) return Number(prev.version);
      // A sentence keeps its claims only while its text is unchanged.
      const before = parseBody(prev.body);
      const beforeClaims = decodeClaims(prev.claim_ids, before.sentences.length);
      const byText = new Map(before.sentences.map((s, i) => [s, beforeClaims[i]]));
      const after = parseBody(text);
      const claims = encodeClaims(after.sentences.map((s) => byText.get(s) ?? []));
      const version = Number(prev.version) + 1;
      await tx.query(
        `insert into message_bodies (workspace_id, step_id, version, subject, body, author, claim_ids, agent_run_id, config_version)
         values ($1, $2, $3, $4, $5, 'owner', $6, $7, $8)`,
        [ctx.ws, stepId, version, prev.subject, text, claims, prev.agent_run_id, prev.config_version],
      );
      // An edit sends the step back for checks (it can't stay ready or approved unseen).
      await tx.query("update sequence_steps set status = 'draft' where id = $1 and status in ('ready','approved')", [stepId]);
      return version;
    },
  });
  if (!r.ok) return r;
  if (r.data === null) return { ok: false, code: "invalid", message: "That draft no longer exists." };
  return { ok: true, version: r.data };
}

// ---------------------------------------------------------------------------------------
// DRAFT.option: choose one of the 2 low-evidence options
// ---------------------------------------------------------------------------------------
export async function chooseOption(db: Db, ctx: ActionContext, input: { stepId: string; option: number }): Promise<DraftActionResult> {
  const o = strict(input, ["stepId", "option"]);
  if (!o || typeof o.stepId !== "string" || !UUID.test(o.stepId) || (o.option !== 1 && o.option !== 2)) return { ok: false, code: "invalid", message: INVALID };
  const stepId = o.stepId;
  const option = o.option;
  const r = await runAction(db, ctx, {
    name: "draft.option",
    idempotencyId: `draft.option:${crypto.randomUUID()}`,
    subject: `step:${stepId}`,
    run: async (tx) => {
      await tx.query("update sequence_steps set chosen_option = $2 where id = $1", [stepId, option]);
    },
  });
  return r.ok ? { ok: true } : r;
}

// ---------------------------------------------------------------------------------------
// DRAFT.why: one line naming the fact and the skeleton, linked to the run that wrote it
// ---------------------------------------------------------------------------------------
export async function whyThisWording(db: Db, stepId: string): Promise<{ line: string; runId: string | null }> {
  const d = await getDraft(db, stepId);
  if (!d) return { line: "We couldn't find this draft.", runId: null };
  const st = await db.query<{ s: string | null }>("select current_stage as s from workspaces w join sequences q on q.workspace_id = w.id where q.id = $1", [d.sequenceId]);
  const stage = (st.rows[0]?.s ?? "seed") as Stage;
  const skeleton = STAGE_SKELETONS[stage]?.find((k) => k.id === (d.skeletonId ?? "A")) ?? STAGE_SKELETONS.seed[0];
  const sourced = d.sentences.find((s) => s.chips.some((c) => c.label === "verified" || c.label === "translated"));
  const fact = sourced ? `Opens with "${sourced.text}"` : "Opens without a sourced fact";
  return { line: `${fact} and follows the ${stage.replace("_", "-")} skeleton ${skeleton.id}: ${skeleton.touch}.`, runId: d.runId };
}

// ---------------------------------------------------------------------------------------
// DRAFT.regenerate and DRAFT.anyway
// ---------------------------------------------------------------------------------------
export interface RegenerateInput {
  accountId: string;
  call: AgentCall;
  nowMs: number;
  /** Today's cap override (tests); otherwise the workspace's daily cap. */
  costCapUsd?: number;
  zone?: string;
  senderName?: string;
}

async function writerInputFromDb(db: Db, ws: string, accountId: string, senderName: string | undefined, draftAnyway: boolean): Promise<WriterInput | string> {
  const w = await db.query<{ stage: Stage | null; name: string }>("select current_stage as stage, name from workspaces where id = $1", [ws]);
  const stage = (w.rows[0]?.stage ?? "seed") as Stage;
  const li = await db.query<{ legal_entity: string; postal_address: string; privacy_url: string; retention_months: number }>(
    "select legal_entity, postal_address, privacy_url, retention_months from legal_identity where workspace_id = $1",
    [ws],
  );
  const legal = li.rows[0];
  if (!legal) return "Add your company's legal name, postal address and privacy notice link first: every email needs them in its footer.";
  const ver = await db.query<{ v: number }>("select coalesce(max(version), 0)::int as v from agent_configs where workspace_id = $1 and stage = $2", [ws, stage]);
  const people = await db.query<{ id: string; name: string; title: string | null }>(
    "select id, name, title from people where workspace_id = $1 and account_id = $2 order by created_at",
    [ws, accountId],
  );
  const hyp = await db.query<{ why_them_claim: string | null; why_now_claim: string | null }>(
    "select why_them_claim::text, why_now_claim::text from account_hypotheses where account_id = $1 order by created_at desc limit 1",
    [accountId],
  );
  const cards = await cardsForAccount(db, ws, accountId);
  const views = await draftInputCards(db, ws, accountId).catch(() => []);
  const hosts = new Set(views.map((v) => v.host.replace(/^www\./, "")));
  const level = evidenceStrength(hosts.size).word.toLowerCase() as "strong" | "some" | "none";
  const voice = await getVoiceProfile(db, ws, "owner");
  const name = senderName?.trim() || w.rows[0]?.name || legal.legal_entity;
  return {
    accountId,
    stage,
    stageVersion: Number(ver.rows[0]?.v ?? 0),
    contacts: people.rows.map((p) => ({ id: p.id, name: p.name, title: p.title ?? "", roleReason: "" })),
    cards,
    whyRows: { whyThem: hyp.rows[0]?.why_them_claim ? [hyp.rows[0].why_them_claim] : [], whyNow: hyp.rows[0]?.why_now_claim ? [hyp.rows[0].why_now_claim] : [] },
    proof: [],
    voice: { summary: voice?.summary ?? "No voice yet: plain, short and friendly.", dials: (voice?.dials as Record<string, number>) ?? {} },
    legal,
    sender: { name, company: legal.legal_entity, unsubscribeUrl: UNSUBSCRIBE_TEMPLATE },
    evidence: level,
    draftAnyway,
  };
}

async function capRefusal(db: Db, ws: string, input: RegenerateInput): Promise<string | null> {
  const zone = input.zone ?? "UTC";
  const cap = typeof input.costCapUsd === "number" ? input.costCapUsd : await getCapUsd(db, ws);
  const spent = await spentOnDay(db, ws, localDay(input.nowMs, zone)).catch(() => 0);
  if (spent + DRAFT_RESERVE_USD > cap) {
    return `Not regenerated: it would go over today's AI spending cap of ${formatUsd(cap)}. Raise the cap in Settings, or try again after it resets.`;
  }
  return null;
}

function hasFooter(body: string, legal: { legal_entity: string; postal_address: string; privacy_url: string }): boolean {
  return body.includes(legal.legal_entity) && body.includes(legal.postal_address) && body.includes(legal.privacy_url) && /unsubscribe/i.test(body);
}

interface PlannedStep {
  personId: string | null;
  stepNo: number;
  dayOffset: number;
  channel: "email" | "linkedin_manual";
  subject: string;
  body: string;
  claims: string[];
  clean: boolean;
}

function planSteps(seq: DraftedSequence, input: WriterInput): PlannedStep[] {
  const known = new Set(input.contacts.map((c) => c.id));
  const ordered = [...seq.steps].sort((a, b) => a.day - b.day);
  return ordered.map((s, i) => {
    const pieces = parseBody(s.body).sentences;
    const perPiece = claimsForPieces(s.sentences, pieces);
    const doc: DraftDocLike = { stage: input.stage, account: input.accountId, subject: s.subject, greeting: s.greeting, sentences: s.sentences, signoff: s.signoff, footer: s.footer, cards: input.cards, stepNo: s.stepNo, channel: s.channel };
    return {
      personId: known.has(s.contactId) ? s.contactId : null,
      stepNo: i + 1,
      dayOffset: s.day,
      channel: s.channel,
      subject: s.subject,
      body: s.body,
      claims: encodeClaims(perPiece),
      clean: unverifiedSentences(doc, { proof: input.proof }).length === 0,
    };
  });
}

async function draftFor(db: Db, ctx: ActionContext, raw: unknown, mode: "regenerate" | "anyway"): Promise<DraftActionResult<{ status: string; sequenceId: string; message: string }>> {
  const o = strict(raw, ["accountId", "call", "nowMs"], ["costCapUsd", "zone", "senderName"]);
  if (!o || typeof o.accountId !== "string" || !UUID.test(o.accountId) || typeof o.call !== "function" || typeof o.nowMs !== "number") {
    return { ok: false, code: "invalid", message: INVALID };
  }
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: FORBIDDEN };
  const input = o as unknown as RegenerateInput;
  const acct = await db.query("select 1 from accounts where id = $1 and workspace_id = $2", [input.accountId, ctx.ws]);
  if (acct.rows.length === 0) return { ok: false, code: "invalid", message: "That account isn't in this workspace." };
  const refusal = await capRefusal(db, ctx.ws, input);
  if (refusal) return { ok: false, code: "cost_cap", message: refusal };

  // Regenerate is the founder's explicit request, so it drafts even with no evidence (as "Draft
  // anyway" does); the draft is then labelled "Low evidence" and its review stays blocked.
  const wi = await writerInputFromDb(db, ctx.ws, input.accountId, input.senderName, true);
  if (typeof wi === "string") return { ok: false, code: "invalid", message: wi };
  let footerOk = true;
  try {
    renderFooter(wi.legal, wi.sender);
  } catch {
    footerOk = false;
  }
  if (!footerOk) return { ok: false, code: "invalid", message: "The footer details aren't complete. Check your legal name, postal address and privacy link." };

  const result = await draftAndReview({
    input: wi,
    call: input.call,
    nowMs: input.nowMs,
    currentStageVersion: async () => {
      const v = await db.query<{ v: number }>("select coalesce(max(version), 0)::int as v from agent_configs where workspace_id = $1 and stage = $2", [ctx.ws, wi.stage]);
      return Number(v.rows[0]?.v ?? 0);
    },
  });
  const model = modelForTier(WRITER_TIER).id;
  const runStatus = result.status === "ready" ? "ok" : result.status;

  if (result.status !== "ready") {
    const message =
      result.status === "needs_you" ? result.message : result.status === "no_draft" ? result.reason : "Your stage changed while this was being written, so the draft was set aside. Try again.";
    await runAction(db, ctx, {
      name: mode === "anyway" ? "draft.anyway" : "draft.regenerate",
      idempotencyId: `draft.${mode}:${crypto.randomUUID()}`,
      subject: `account:${input.accountId}`,
      run: async (tx) => {
        await tx.query(
          `insert into agent_runs (workspace_id, job_type, trace_id, model, prompt_version, config_version, status, outcome, request_id, error)
           values ($1, 'drafting', $2, $3, $4, $5, $6, $6, $7, $8)`,
          [ctx.ws, crypto.randomUUID(), model, WRITER_PROMPT_VERSION, String(wi.stageVersion), runStatus, `none:${runStatus}`, message.slice(0, 500)],
        );
      },
    });
    return { ok: false, code: result.status, message };
  }

  const seq = result.sequence;
  const planned = planSteps(seq, wi);
  const label = seq.label ?? (wi.evidence === "strong" ? null : "Low evidence");
  const blockReview = seq.reviewBlockedWithoutSourcedWhy || wi.evidence === "none";
  const runId = crypto.randomUUID();

  const live = await db.query<{ id: string }>(
    "select id from sequences where account_id = $1 and workspace_id = $2 and status not in ('ended','superseded','cancelled') order by version desc limit 1",
    [input.accountId, ctx.ws],
  );
  let sequenceId: string | null = live.rows[0]?.id ?? null;
  if (sequenceId) {
    const existing = await db.query<{ id: string; person_id: string | null; step_no: number; channel: string }>(
      "select id, person_id, step_no, channel from sequence_steps where sequence_id = $1 order by step_no",
      [sequenceId],
    );
    const same =
      existing.rows.length === planned.length &&
      existing.rows.every((e, i) => e.person_id === planned[i].personId && Number(e.step_no) === planned[i].stepNo && e.channel === planned[i].channel);
    if (!same) sequenceId = null; // a different shape: a whole new version below
    else {
      const r = await runAction(db, ctx, {
        name: mode === "anyway" ? "draft.anyway" : "draft.regenerate",
        idempotencyId: `draft.${mode}:${runId}`,
        subject: `account:${input.accountId}`,
        run: async (tx) => {
          await insertRun(tx, ctx.ws, runId, model, wi.stageVersion);
          for (let i = 0; i < planned.length; i++) {
            const p = planned[i];
            const stepId = existing.rows[i].id;
            const v = await tx.query<{ v: number }>("select coalesce(max(version), 0)::int as v from message_bodies where step_id = $1", [stepId]);
            await tx.query(
              `insert into message_bodies (workspace_id, step_id, version, subject, body, author, claim_ids, agent_run_id, config_version)
               values ($1, $2, $3, $4, $5, 'agent', $6, $7, $8)`,
              [ctx.ws, stepId, Number(v.rows[0].v) + 1, p.subject, p.body, p.claims, runId, wi.stageVersion > 0 ? wi.stageVersion : null],
            );
            // Regenerate voids any approval: every step goes back to draft for review.
            await tx.query("update sequence_steps set status = 'draft', chosen_option = null, day_offset = $2 where id = $1", [stepId, p.dayOffset]);
          }
          await tx.query("update sequences set status = 'draft', label = $2, evidence_level = $3, agent_run_id = $4 where id = $1", [sequenceId, label, wi.evidence, runId]);
          await markReady(tx, existing.rows.map((e) => e.id), planned, wi.legal, blockReview);
        },
      });
      if (!r.ok) return r;
      return { ok: true, status: "drafted", sequenceId: sequenceId!, message: "New drafts written. They need your review." };
    }
  }

  // No live sequence (or a different shape): a new version through the store.
  const runRes = await runAction(db, ctx, {
    name: "agent.run",
    idempotencyId: `agent.run:${runId}`,
    subject: `account:${input.accountId}`,
    run: async (tx) => insertRun(tx, ctx.ws, runId, model, wi.stageVersion),
  });
  if (!runRes.ok) return runRes;
  const saved = await saveSequence(db, ctx, {
    accountId: input.accountId,
    steps: planned.map((p) => ({ personId: p.personId, stepNo: p.stepNo, dayOffset: p.dayOffset, channel: p.channel, subject: p.subject, body: p.body, claimIds: p.claims })),
    label,
    evidenceLevel: wi.evidence ?? null,
    skeletonId: seq.steps[0]?.skeletonId ?? null,
    agentRunId: runId,
    configVersion: wi.stageVersion > 0 ? wi.stageVersion : null,
    idempotencyId: `sequence.save:${runId}`,
  });
  if (!saved.ok) return saved;
  const stepIds = saved.data?.stepIds ?? [];
  const r2 = await runAction(db, ctx, {
    name: mode === "anyway" ? "draft.anyway" : "draft.regenerate",
    idempotencyId: `draft.${mode}:${runId}`,
    subject: `account:${input.accountId}`,
    run: async (tx) => markReady(tx, stepIds, planned, wi.legal, blockReview),
  });
  if (!r2.ok) return r2;
  return { ok: true, status: "drafted", sequenceId: saved.data!.sequenceId, message: "Drafts written. They need your review." };
}

async function insertRun(tx: PgClient, ws: string, runId: string, model: string, stageVersion: number): Promise<void> {
  await tx.query(
    `insert into agent_runs (id, workspace_id, job_type, trace_id, model, prompt_version, config_version, status, outcome, request_id)
     values ($1, $2, 'drafting', $3, $4, $5, $6, 'ok', 'ok', 'none:ok')`,
    [runId, ws, crypto.randomUUID(), model, WRITER_PROMPT_VERSION, String(stageVersion)],
  );
  await tx.query("insert into agent_outputs (workspace_id, run_id, kind) values ($1, $2, 'sequence')", [ws, runId]);
}

/** Steps that passed the reviewer and every code check, with the footer and no Unverified fact, become ready. */
async function markReady(tx: PgClient, stepIds: string[], planned: PlannedStep[], legal: { legal_entity: string; postal_address: string; privacy_url: string }, blockReview: boolean): Promise<void> {
  if (blockReview) return;
  for (let i = 0; i < stepIds.length; i++) {
    const p = planned[i];
    if (!p || !p.clean) continue;
    if (p.channel === "email" && !hasFooter(p.body, legal)) continue;
    await tx.query("update sequence_steps set status = 'ready' where id = $1 and status = 'draft'", [stepIds[i]]);
  }
}

/** DRAFT.regenerate: a new body version for every step (approval voided), "Needs review". */
export async function regenerate(db: Db, ctx: ActionContext, input: RegenerateInput): Promise<DraftActionResult<{ status: string; sequenceId: string; message: string }>> {
  return draftFor(db, ctx, input, "regenerate");
}

/** DRAFT.anyway: a None-evidence account gets a "Low evidence" draft; review stays blocked. */
export async function draftAnyway(db: Db, ctx: ActionContext, input: RegenerateInput): Promise<DraftActionResult<{ status: string; sequenceId: string; message: string }>> {
  return draftFor(db, ctx, input, "anyway");
}
