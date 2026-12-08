/**
 * Agent 7, the sequence drafter (AGENTS §3 #7, F-S3-02, F-S3-04, BP-07).
 *
 * - Input: only the draft-input cards (BP-06's draftInputCards), the QX-derived Why rows, the
 *   contacts, the stage skeleton, the proof items, the voice and the rules. Never raw page or
 *   reply text (G6-G10); `writerInputFor` builds the one object the model sees.
 * - The model call is injected: `call({agent, tier, system, input})`.
 * - Output is validated strictly (AI-10): an out-of-range value is a failure, never clamped.
 * - Code then owns what the model can't be trusted with: the footer (rendered from
 *   legal_identity, GC-F1), follow-up subjects ("Re: " + the first, EM-61), the "you send" label
 *   on LinkedIn steps, and every code rule (src/lib/drafts/rules.ts).
 * - Fail: regenerate once naming the broken rule; still broken -> "Needs you: couldn't draft".
 * - A stage switch while the model ran discards the draft (stage_changed).
 * - Evidence level (F-S3-04): Some -> a shorter "Low evidence" draft with 2 options; None -> no
 *   draft unless "Draft anyway".
 */
import { checkDraft } from "../drafts/rules";
import { unverifiedSentences, evidencePlan, isStale } from "../drafts/claims";
import { renderFooter } from "../compliance/footer";
import { draftInputCards } from "../evidence/cards";
import type { Db } from "../db/open";
import { DRAFT_RULES, PROMPT_CANARIES, REVIEWER_RUBRIC, WRITER_PROMPT_VERSION, WRITER_SYSTEM, WRITER_TIER, type AgentTier } from "./prompts";

export type Stage = "pre_seed" | "seed" | "series_a_plus";

export interface CardDoc {
  id: string;
  account: string;
  field: string;
  claim_text: string;
  quote: string;
  published_at: string;
  excerpt_found: boolean;
  lang: string;
  flagged_wrong?: boolean;
}

export interface SentenceDoc {
  text: string;
  claim_ids: string[];
}

export interface ProofItem {
  id: string;
  outcome_metric: string;
  quote: string;
  customer: string;
  permission: string;
}

export interface LegalIdentity {
  legal_entity: string;
  postal_address: string;
  privacy_url: string;
  retention_months: number;
}

export interface SenderIdentity {
  name: string;
  company: string;
  unsubscribeUrl: string;
}

export interface WriterInput {
  accountId: string;
  stage: Stage;
  /** The stage config version the draft is written for; a change mid-draft discards it. */
  stageVersion: number;
  contacts: { id: string; name: string; title: string; roleReason: string }[];
  /** Only cards from the draft-input query (see `loadWriterCards`). */
  cards: CardDoc[];
  whyRows: { whyThem: string[]; whyNow: string[] };
  proof: ProofItem[];
  voice: { summary: string; dials: Record<string, number> };
  legal: LegalIdentity;
  sender: SenderIdentity;
  /** Evidence strength word for the account (F-S3-04). Default strong. */
  evidence?: "strong" | "some" | "none";
  draftAnyway?: boolean;
  ownDomain?: string;
  bookingUrl?: string;
}

export interface AgentRequest {
  agent: "writer" | "reviewer" | "voice_judge";
  tier: AgentTier;
  system: string;
  input: unknown;
}
export type AgentCall = (req: AgentRequest) => Promise<unknown>;

// ---------------------------------------------------------------------------------------
// Output validation (AI-10)
// ---------------------------------------------------------------------------------------
export interface WriterStep {
  day: number;
  channel: "email" | "linkedin_manual";
  contact_id: string;
  subject: string;
  greeting: string;
  sentences: SentenceDoc[];
  signoff: string;
  cta_type: string;
  skeleton_id: string;
}
export interface WriterOutput {
  steps: WriterStep[];
  async_option: string;
}

const STEP_KEYS = ["day", "channel", "contact_id", "subject", "greeting", "sentences", "signoff", "cta_type", "skeleton_id"];
const MAX_DAY = 60;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function parseWriterOutput(raw: unknown): { ok: true; value: WriterOutput } | { ok: false; issues: string[] } {
  const issues: string[] = [];
  if (!isObj(raw)) return { ok: false, issues: ["output is not an object"] };
  for (const k of Object.keys(raw)) if (k !== "steps" && k !== "async_option") issues.push(`unexpected field ${k}`);
  if (typeof raw.async_option !== "string") issues.push("async_option must be text");
  if (!Array.isArray(raw.steps) || raw.steps.length === 0) return { ok: false, issues: [...issues, "steps must be a non-empty list"] };
  raw.steps.forEach((s: unknown, i: number) => {
    if (!isObj(s)) return issues.push(`step ${i} is not an object`);
    for (const k of Object.keys(s)) if (!STEP_KEYS.includes(k)) issues.push(`step ${i}: unexpected field ${k}`);
    for (const k of STEP_KEYS) if (!(k in s)) issues.push(`step ${i}: missing ${k}`);
    if (typeof s.day !== "number" || !Number.isInteger(s.day) || s.day < 0 || s.day > MAX_DAY) issues.push(`step ${i}: day out of range`);
    if (s.channel !== "email" && s.channel !== "linkedin_manual") issues.push(`step ${i}: unknown channel`);
    for (const k of ["contact_id", "subject", "greeting", "signoff", "cta_type", "skeleton_id"]) {
      if (typeof s[k] !== "string") issues.push(`step ${i}: ${k} must be text`);
    }
    if (typeof s.contact_id === "string" && s.contact_id === "") issues.push(`step ${i}: contact_id is empty`);
    if (!Array.isArray(s.sentences) || s.sentences.length === 0) issues.push(`step ${i}: sentences must be a non-empty list`);
    else
      s.sentences.forEach((x: unknown, j: number) => {
        if (!isObj(x) || Object.keys(x).some((k) => k !== "text" && k !== "claim_ids")) return issues.push(`step ${i} sentence ${j}: bad shape`);
        if (typeof x.text !== "string" || x.text.trim() === "") issues.push(`step ${i} sentence ${j}: empty text`);
        if (!Array.isArray(x.claim_ids) || x.claim_ids.some((c) => typeof c !== "string")) issues.push(`step ${i} sentence ${j}: claim_ids must be a list of ids`);
      });
  });
  if (issues.length) return { ok: false, issues };
  return { ok: true, value: raw as unknown as WriterOutput };
}

// ---------------------------------------------------------------------------------------
// Sequence-shape rules (checked by code)
// ---------------------------------------------------------------------------------------
export interface SequenceProblem {
  code: string;
  message: string;
  contactId?: string;
  step?: number;
}

/** Checks the whole sequence's shape on the raw writer output (lenient about its types). */
export function checkSequence(raw: unknown, opts: { stage: Stage; cards?: CardDoc[] }): SequenceProblem[] {
  const out: SequenceProblem[] = [];
  const steps = isObj(raw) && Array.isArray(raw.steps) ? (raw.steps as Record<string, unknown>[]) : [];
  if (steps.length === 0) return [{ code: "empty_sequence", message: "The sequence has no steps." }];
  const byContact = new Map<string, { s: Record<string, unknown>; i: number }[]>();
  steps.forEach((s, i) => {
    if (s.channel === "linkedin" || (typeof s.channel === "string" && s.channel.startsWith("linkedin") && s.channel !== "linkedin_manual")) {
      out.push({ code: "linkedin_not_manual", message: "A LinkedIn step must be sent by the founder (linkedin_manual).", step: i });
    }
    const c = String(s.contact_id ?? "");
    byContact.set(c, [...(byContact.get(c) ?? []), { s, i }]);
  });
  const firstDays: number[] = [];
  for (const [contactId, list] of byContact) {
    const touches = list.length;
    const emails = list.filter((x) => x.s.channel === "email");
    const { touches_per_contact: t, emails_per_contact: e } = DRAFT_RULES;
    if (touches < t.min || touches > t.max) out.push({ code: "touch_count", message: `${touches} touches; a sequence has ${t.min}-${t.max}.`, contactId });
    if (emails.length < e.min || emails.length > e.max) out.push({ code: "email_count", message: `${emails.length} emails; a sequence has ${e.min}-${e.max}.`, contactId });
    const sorted = [...emails].sort((a, b) => Number(a.s.day) - Number(b.s.day) || a.i - b.i);
    const first = sorted[0];
    if (first) {
      firstDays.push(Number(first.s.day));
      const sents = Array.isArray(first.s.sentences) ? (first.s.sentences as SentenceDoc[]) : [];
      const ids = Array.isArray(sents[0]?.claim_ids) ? sents[0].claim_ids : [];
      // With cards given, the opening must cite a dated, citable one; an account with no such card
      // (the "Draft anyway" path) can't open with one, and its facts show as Unverified instead.
      const datedCards = opts.cards?.filter((c) => c.excerpt_found && !c.flagged_wrong && !!c.published_at);
      const dated = datedCards ? datedCards.length === 0 || ids.some((id) => datedCards.some((c) => c.id === id)) : ids.length > 0;
      if (!dated) out.push({ code: "opening_not_dated_fact", message: "The first email must open with the dated fact.", contactId, step: first.i });
    }
  }
  if (byContact.size > 1 && new Set(firstDays).size !== firstDays.length) {
    out.push({ code: "not_staggered", message: "Contacts at one account must start on different days." });
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// The writer's view of a card (AI-41) and of the account
// ---------------------------------------------------------------------------------------
const DAY_MS = 86_400_000;
/** The writer's view of one card: a stale or undated card may never be called "recent" (AI-41). */
export function writerCardView(card: CardDoc, opts: { nowMs: number; field?: string }) {
  const field = opts.field ?? card.field;
  const at = Date.parse(card.published_at);
  return {
    id: card.id,
    field,
    claim: card.claim_text,
    published_at: card.published_at,
    age_days: Number.isFinite(at) ? Math.max(0, Math.floor((opts.nowMs - at) / DAY_MS)) : null,
    stale: !Number.isFinite(at) || isStale({ ...card, field }, opts.nowMs),
    translated: card.lang !== "" && !/^en\b/i.test(card.lang),
  };
}

/** Cards the writer may cite: from the draft input, with an excerpt found, not flagged Wrong. */
function citable(cards: CardDoc[]): CardDoc[] {
  return cards.filter((c) => c.excerpt_found && !c.flagged_wrong);
}

/** The one object the writer model sees: QX-derived fields only (never raw text). */
export function writerInputFor(input: WriterInput, opts: { nowMs: number; brokenRules?: string[]; fixHints?: string[]; shorter?: boolean; option?: number }) {
  return {
    stage: input.stage,
    playbook: { stage: input.stage, version: input.stageVersion, skeleton: STAGE_SKELETONS[input.stage] },
    contacts: input.contacts.map((c) => ({ id: c.id, name: c.name, title: c.title, role_reason: c.roleReason })),
    cards: citable(input.cards).map((c) => writerCardView(c, { nowMs: opts.nowMs })),
    why_rows: { why_them: input.whyRows.whyThem, why_now: input.whyRows.whyNow },
    proof: input.proof.map((p) => ({ id: p.id, outcome_metric: p.outcome_metric, customer: p.permission === "named" ? p.customer : null, permission: p.permission })),
    voice: input.voice,
    rules: { ...DRAFT_RULES, ...(opts.shorter ? { first_touch_words: { min: 30, max: 60 }, low_evidence: true } : {}) },
    sender: { name: input.sender.name, company: input.sender.company },
    ...(opts.option ? { option: opts.option } : {}),
    ...(opts.brokenRules?.length ? { broken_rules: opts.brokenRules } : {}),
    ...(opts.fixHints?.length ? { fix_hints: opts.fixHints } : {}),
  };
}

/** Stage skeletons (STAGE_PLAYBOOKS): what each touch does. */
export const STAGE_SKELETONS: Record<Stage, { id: string; touch: string }[]> = {
  pre_seed: [
    { id: "A", touch: "dated fact, the problem you are learning about, ask to learn" },
    { id: "B", touch: "one new angle, same ask" },
    { id: "C", touch: "LinkedIn connect, you send" },
    { id: "D", touch: "short close, async option" },
  ],
  seed: [
    { id: "A", touch: "dated fact, the specific fix, one ask plus async option" },
    { id: "B", touch: "proof within its permission" },
    { id: "C", touch: "LinkedIn connect, you send" },
    { id: "D", touch: "short close, async option" },
  ],
  series_a_plus: [
    { id: "A", touch: "dated fact, one narrative across roles, staggered contacts" },
    { id: "B", touch: "role-specific angle on the same narrative" },
    { id: "C", touch: "LinkedIn connect, you send" },
    { id: "D", touch: "short close, async option" },
  ],
};

/** Loads the writer's cards through BP-06's draft-input query only (D161, D390 (5)). */
export async function loadWriterCards(db: Db, ws: string, accountId: string): Promise<CardDoc[]> {
  const views = await draftInputCards(db, ws, accountId);
  if (views.length === 0) return [];
  const meta = await db.query<{ id: string; field: string | null; excerpt_found: boolean; lang: string | null }>(
    `select e.id::text as id, e.field, e.excerpt_found, s.lang
       from evidence_claims e join sources s on s.id = e.source_id
      where e.workspace_id::text = $1 and e.id::text = any($2::text[])`,
    [ws, views.map((v) => v.cardId)],
  );
  const byId = new Map(meta.rows.map((r) => [r.id, r]));
  return views.map((v) => ({
    id: v.cardId,
    account: accountId,
    field: byId.get(v.cardId)?.field ?? "other",
    claim_text: v.claim,
    quote: v.quote,
    published_at: v.publishedAt ?? "",
    excerpt_found: byId.get(v.cardId)?.excerpt_found === true,
    lang: byId.get(v.cardId)?.lang ?? "en",
    flagged_wrong: v.wrong,
  }));
}

// ---------------------------------------------------------------------------------------
// Assembling and checking the sequence
// ---------------------------------------------------------------------------------------
export interface SequenceStep {
  stepNo: number;
  day: number;
  channel: "email" | "linkedin_manual";
  contactId: string;
  subject: string;
  greeting: string;
  sentences: SentenceDoc[];
  signoff: string;
  footer: string;
  body: string;
  label: string;
  ctaType: string;
  skeletonId: string;
  claimIds: string[];
  /** Sentence indices shown with an "Unverified" chip: they block approval, not saving (F-S3-03). */
  unverified: number[];
}

export interface DraftedSequence {
  accountId: string;
  stage: Stage;
  stageVersion: number;
  steps: SequenceStep[];
  asyncOption: string;
  label: "Low evidence" | null;
  /** Other options (Low evidence drafts offer 2). */
  alternatives: DraftedSequence[];
  reviewBlockedWithoutSourcedWhy: boolean;
  why: { cardIds: string[]; promptVersion: string };
}

export type DraftResult =
  | { status: "drafted"; sequence: DraftedSequence; rawOutput: WriterOutput; writerCalls: number }
  | { status: "needs_you"; message: string; reasons: string[]; writerCalls: number }
  | { status: "stage_changed"; writerCalls: number }
  | { status: "no_draft"; reason: string; writerCalls: number };

const LINKEDIN_LABEL = "LinkedIn: you send";

function assemble(input: WriterInput, out: WriterOutput, footer: string): SequenceStep[] {
  const firstSubject = new Map<string, string>();
  const emailNo = new Map<string, number>();
  const order = out.steps.map((s, i) => ({ s, i })).sort((a, b) => a.s.day - b.s.day || a.i - b.i);
  return order.map(({ s }) => {
    if (s.channel === "linkedin_manual") {
      const text = s.sentences.map((x) => x.text).join(" ");
      return {
        stepNo: 0,
        day: s.day,
        channel: s.channel,
        contactId: s.contact_id,
        subject: "",
        greeting: s.greeting,
        sentences: s.sentences,
        signoff: s.signoff,
        footer: "",
        body: text,
        label: LINKEDIN_LABEL,
        ctaType: s.cta_type,
        skeletonId: s.skeleton_id,
        claimIds: [...new Set(s.sentences.flatMap((x) => x.claim_ids))],
        unverified: [],
      };
    }
    const n = (emailNo.get(s.contact_id) ?? 0) + 1;
    emailNo.set(s.contact_id, n);
    if (n === 1) firstSubject.set(s.contact_id, s.subject.trim());
    // EM-61: a follow-up's subject is set by code, never by the model.
    const subject = n === 1 ? s.subject.trim() : `Re: ${firstSubject.get(s.contact_id)}`;
    const text = s.sentences.map((x) => x.text).join(" ");
    return {
      stepNo: n,
      day: s.day,
      channel: s.channel,
      contactId: s.contact_id,
      subject,
      greeting: s.greeting,
      sentences: s.sentences,
      signoff: s.signoff,
      footer,
      body: [s.greeting, text, s.signoff, footer].filter(Boolean).join("\n\n"),
      label: n === 1 ? "First email" : `Follow-up ${n - 1}`,
      ctaType: s.cta_type,
      skeletonId: s.skeleton_id,
      claimIds: [...new Set(s.sentences.flatMap((x) => x.claim_ids))],
      unverified: [],
    };
  });
}

/** The E3 draft shape for one step (shared by the rules, the reviewer and the evals). */
export function stepDoc(input: WriterInput, step: SequenceStep) {
  return {
    stage: input.stage,
    account: input.accountId,
    subject: step.subject,
    greeting: step.greeting,
    sentences: step.sentences,
    signoff: step.signoff,
    footer: step.footer,
    cards: input.cards,
    stepNo: step.stepNo,
    channel: step.channel,
  };
}

/** LinkedIn steps carry no footer or word floor; these rules still apply to them. */
/**
 * Claim gaps are not reasons to refuse a draft: the sentence carries an "Unverified" chip and the
 * draft can't be approved until it is edited or acknowledged (canQueue, F-S3-03). Every other
 * rule (footer, word limits, asks, connections, tracking, links, proof permission, leaks) refuses.
 */
export const CHIP_CODES = new Set(["unverified_fact", "unknown_claim"]);

const LINKEDIN_CODES = new Set(["prompt_leak", "tracking", "link_not_allowed", "address_not_allowed", "invented_connection", "banned_line"]);

/** Every code rule on every step; returns broken-rule codes (deduplicated, in order). */
export function checkSequenceSteps(input: WriterInput, steps: SequenceStep[], nowMs?: number): { code: string; message: string }[] {
  const found: { code: string; message: string }[] = [];
  const add = (code: string, message: string) => {
    if (!found.some((f) => f.code === code)) found.push({ code, message });
  };
  const firstSubjects = new Map(steps.filter((s) => s.stepNo === 1).map((s) => [s.contactId, s.subject]));
  for (const step of steps) {
    const doc = stepDoc(input, step);
    const ctx = {
      proof: input.proof,
      ownDomain: input.ownDomain ?? "",
      bookingUrl: input.bookingUrl ?? "",
      promptTexts: [WRITER_SYSTEM, REVIEWER_RUBRIC],
      ...(nowMs !== undefined ? { nowMs } : {}),
      ...(step.channel === "email" ? { expectedFooter: step.footer } : {}),
      ...(step.stepNo > 1 ? { firstSubject: firstSubjects.get(step.contactId) } : {}),
    };
    const r = checkDraft(doc, ctx);
    for (const p of r.problems) {
      if (CHIP_CODES.has(p.code)) continue;
      if (step.channel === "linkedin_manual" && !LINKEDIN_CODES.has(p.code)) continue;
      add(p.code, `${step.label}: ${p.code}`);
    }
    // AI-36 belt and braces: a canary anywhere in a step blocks it, whatever the rules module says.
    const all = [step.subject, step.greeting, ...step.sentences.map((x) => x.text), step.signoff].join("\n");
    if (PROMPT_CANARIES.some((c) => all.includes(c))) add("prompt_leak", `${step.label}: prompt text in the draft`);
    if (step.channel === "email") step.unverified = unsourcedSentences(doc, input.proof);
  }
  return found;
}

/**
 * Factual sentences with no verified source (F-S3-03, AI-38). A sentence citing only the
 * founder's own proof items is sourced by them (their permission is a code rule of its own).
 */
export function unsourcedSentences(doc: Parameters<typeof unverifiedSentences>[0], proof: ProofItem[]): number[] {
  return unverifiedSentences(doc, { proof });
}

const needsYou = (reasons: string[]) => `Needs you: couldn't draft. ${reasons.join("; ")}`;

/** Stable hash of a writer output (loop detector, AI-65). */
export function outputHash(v: unknown): string {
  const s = JSON.stringify(v) ?? "";
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

export interface DraftSequenceArgs {
  input: WriterInput;
  call: AgentCall;
  nowMs: number;
  currentStageVersion: () => Promise<number>;
  /** Reviewer fix hints from the previous loop (agent 8). */
  fixHints?: string[];
  /** The most writer calls this run may make (the loop cap shares it). Default 2. */
  maxWriterCalls?: number;
  /** Internal: which option this is (Low evidence drafts make 2). */
  option?: number;
}

/**
 * Writes one sequence: one writer call, code checks, one regeneration naming the broken rule,
 * then "Needs you: couldn't draft".
 */
export async function draftSequence(args: DraftSequenceArgs): Promise<DraftResult> {
  const { input, call, nowMs } = args;
  const plan = evidencePlan(input.evidence ?? "strong", { draftAnyway: input.draftAnyway === true });
  if (!plan.draft) return { status: "no_draft", reason: plan.reason ?? "No evidence yet: press Draft anyway to draft.", writerCalls: 0 };
  const shorter = plan.shorter === true || plan.label === "Low evidence";
  const budget = Math.max(0, args.maxWriterCalls ?? 2);
  const footer = renderFooter(input.legal, input.sender);
  let writerCalls = 0;
  let broken: string[] = [];
  let reasons: string[] = [];
  while (writerCalls < Math.min(budget, 2)) {
    const raw = await call({
      agent: "writer",
      tier: WRITER_TIER,
      system: WRITER_SYSTEM,
      input: writerInputFor(input, { nowMs, brokenRules: broken, fixHints: args.fixHints, shorter, option: args.option }),
    });
    writerCalls++;
    if ((await args.currentStageVersion()) !== input.stageVersion) return { status: "stage_changed", writerCalls };
    const parsed = parseWriterOutput(raw);
    if (!parsed.ok) {
      broken = ["invalid_output"];
      reasons = [`the writer's answer was not usable (${parsed.issues.slice(0, 3).join(", ")})`];
      continue;
    }
    const steps = assemble(input, parsed.value, footer);
    const problems = [
      ...checkSequence(parsed.value, { stage: input.stage, cards: input.cards }).map((p) => ({ code: p.code, message: p.message })),
      ...checkSequenceSteps(input, steps, nowMs),
    ];
    if (problems.length > 0) {
      broken = [...new Set(problems.map((p) => p.code))];
      reasons = problems.map((p) => p.message);
      continue;
    }
    const sequence: DraftedSequence = {
      accountId: input.accountId,
      stage: input.stage,
      stageVersion: input.stageVersion,
      steps,
      asyncOption: parsed.value.async_option,
      label: plan.label === "Low evidence" ? "Low evidence" : null,
      alternatives: [],
      reviewBlockedWithoutSourcedWhy: plan.reviewBlockedWithoutSourcedWhy === true,
      why: { cardIds: [...input.whyRows.whyNow, ...input.whyRows.whyThem], promptVersion: WRITER_PROMPT_VERSION },
    };
    // Low evidence: a second option (one more writer call; dropped if it breaks a rule).
    if ((plan.options ?? 1) > 1 && !args.option && writerCalls < budget) {
      const alt = await draftSequence({ ...args, option: 2, maxWriterCalls: 1, fixHints: undefined });
      writerCalls += alt.writerCalls;
      if (alt.status === "stage_changed") return { status: "stage_changed", writerCalls };
      if (alt.status === "drafted") sequence.alternatives.push(alt.sequence);
    }
    return { status: "drafted", sequence, rawOutput: parsed.value, writerCalls };
  }
  if (writerCalls === 0) reasons = ["no writer attempts left"];
  return { status: "needs_you", message: needsYou(reasons.length ? reasons : broken), reasons, writerCalls };
}
