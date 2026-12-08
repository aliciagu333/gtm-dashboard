/**
 * Agent 11, the meeting-kit builder (AGENTS §2 row 11; MEETING_KIT_SPEC "Every stage", "1 Discovery",
 * "2 Demo / solution"; SCREENS_SPEC §5 kit order). One fresh research call (a web search for news),
 * then one writer call that may only cite the account's stored evidence or that news. Code checks
 * the answer: a fact without a known source is dropped, "Say this" is 120 words or fewer (one retry,
 * then cut at a sentence), and each qualification field is known or unknown, never a number.
 * A failed research call still opens the kit, labelled partial. Pre-seed kits add the interview
 * guide (INTERVIEW_GUIDE.md) and the commitment rate with its denominator (F-S6-04).
 *
 * The kit is stored as a new meeting_kits version through the action wrapper; the founder's prep
 * view reads the newest version (kit version logged on the outcome, F-S6-06).
 */
import type { Db } from "../db/open";
import type { ActionContext, ActionResult } from "../db/action";
import { runAction } from "../db/action";
import type { CallModelRequest } from "../ai/client";
import type { ModelResult } from "../ai/types";
import type { SearchResult } from "../contracts/research";
import type { CompanyStage } from "../contracts/stage-config";
import { commitmentRate, type CommitmentRate } from "./ladder";
import { KIT_STAGE_LABELS, type KitStage } from "./kit-stages";
import { isEnterpriseSeller } from "../kits/enterprise";

export const NO_HISTORY = "No history yet";
export const PARTIAL_LABEL = "partial — missing fresh news";
export const SAY_THIS_MAX_WORDS = 120;
export const KIT_SCHEMA = "meeting_kit";
export const KIT_MAX_TOKENS = 2_048;

/** BP-27 (D601): the nine MEETING_KIT_SPEC kit stages (BP-17 built discovery and demo). */
export type KitKind = KitStage;

export const SECTION_TITLES = {
  attendees: "Who is coming",
  why_they_took_it: "Why they took the meeting",
  pains: "Their pains",
  talk_track: "Talk track",
  questions: "Questions to ask",
  objections: "Objections and proof",
  ask: "The ask",
} as const;
export type SectionKey = keyof typeof SECTION_TITLES;
export const SECTION_KEYS = Object.keys(SECTION_TITLES) as SectionKey[];

/** MEETING_KIT_SPEC stages 3–9 (BP-27, F-S6-01): Goal, Talk track, Questions, Objections, Proof, Next step, Prepares. */
export const LATER_SECTION_TITLES = {
  goal: "Goal",
  talk_track: "Talk track",
  questions: "Questions to ask",
  objections: "Objections and answers",
  proof: "Proof",
  next_step: "Next step",
  prepares: "What to prepare",
} as const;
export const LATER_SECTION_KEYS = Object.keys(LATER_SECTION_TITLES) as Array<keyof typeof LATER_SECTION_TITLES>;

/** The enterprise pack (F-S6-05, D605): in the stage 3 and 7 kits of an enterprise or regulated seller. */
export const PACK_SECTION_TITLES = {
  security_objections: "Security objections",
  procurement_objections: "Procurement objections",
  stakeholder_map: "Stakeholder map",
} as const;
export const PACK_SECTION_KEYS = Object.keys(PACK_SECTION_TITLES) as Array<keyof typeof PACK_SECTION_TITLES>;
export const PACK_KIT_STAGES: readonly KitKind[] = ["technical_security", "procurement_legal"];

/** One line per stage: what the meeting is for (MEETING_KIT_SPEC goals). */
const STAGE_GOALS: Readonly<Record<KitKind, string>> = {
  discovery: "Goal: agree the problem and its cost; qualify in or out. Problem first; budget before the end.",
  demo: "Goal: their workflow solved and the decision process named. Demo only mapped pains.",
  technical_security: "Goal: clear the security and technical review with a dated sign-off.",
  pilot: "Goal: a pilot or design partnership with written success criteria and an end date.",
  proposal: "Goal: a proposal they can sign, priced on the value they named.",
  negotiation: "Goal: agree terms without giving away value; trade, never just discount.",
  procurement_legal: "Goal: get through procurement and legal with a dated path to signature.",
  close: "Goal: a signed agreement and a dated kickoff.",
  handoff: "Goal: a clean handoff to onboarding, with the promises made written down.",
};

const sectionTitles = (kind: KitKind): Record<string, string> =>
  kind === "discovery" || kind === "demo" ? SECTION_TITLES : LATER_SECTION_TITLES;

export const QUALIFICATION_FIELDS = {
  problem_with_cost: "A problem with a cost",
  second_stakeholder: "A second person involved",
  dated_next_step: "A dated next step",
  budget_range: "Budget range",
  timeline: "Timeline",
} as const;
export type QualificationField = keyof typeof QUALIFICATION_FIELDS;
export const QUALIFICATION_KEYS = Object.keys(QUALIFICATION_FIELDS) as QualificationField[];

/** Pre-seed interview guide (research/AG-1-founder-market/INTERVIEW_GUIDE.md §1-§5). */
export const INTERVIEW_GUIDE: ReadonlyArray<{ title: string; prompts: string[] }> = [
  { title: "Context", prompts: ["What are you building, and for whom?", "Who on the team does this today, and how many hours did it take last week?"] },
  {
    title: "Last time it happened",
    prompts: ["Walk me through the last time this happened.", "What was the hardest part? Why is it you doing it?", "After it, where did your notes go?"],
  },
  { title: "Workarounds and spend", prompts: ["What have you tried for this, and what did you pay?", "What did the last slow month cost you?"] },
  { title: "Boundaries", prompts: ["What have you handed off before, and what did you take back?"] },
  {
    title: "Close: ask for a commitment",
    prompts: ["Would you look at a prototype for 20 minutes next week?", "Who else is fighting this? Would you intro me?", "For a strong signal only: a paid design partnership or a deposit?"],
  },
];

export interface KitItem {
  text: string;
  refs: string[];
  /** The same refs, as BP-27's readers name them (set by getKit). */
  claimIds?: string[];
}
export interface KitSection {
  key: string;
  title: string;
  items: KitItem[];
  emptyText: string | null;
}
export interface KitSource {
  ref: string;
  label: string;
  url: string | null;
}
export interface KitContent {
  sayThis: string;
  order: string[];
  sections: KitSection[];
  qualification: Array<{ field: QualificationField; label: string; state: "known" | "unknown" }>;
  sources: KitSource[];
  interviewGuide: typeof INTERVIEW_GUIDE | null;
  commitmentRate: CommitmentRate | null;
  partial: boolean;
  label: string | null;
  /** BP-27: the enterprise pack, or null (not stage 3 or 7, or not an enterprise seller). */
  enterprisePack?: { sections: KitSection[] } | null;
}
/** As read back (getKit): each item also names its refs as `claimIds` (BP-27 readers). */
export interface ReadKitSection extends Omit<KitSection, "items"> {
  items: Array<KitItem & { claimIds: string[] }>;
}
export interface Kit extends Omit<KitContent, "sections" | "enterprisePack"> {
  sections: ReadKitSection[];
  enterprisePack: { sections: ReadKitSection[] } | null;
  id: string;
  meetingId: string;
  stage: KitKind;
  kind: KitKind;
  companyStage: CompanyStage | null;
  version: number;
  builtAt: string;
}

export interface KitDeps {
  /** The budgeted model call (agent 11 runs on the founder's own key). */
  model: (req: CallModelRequest) => Promise<ModelResult>;
  /** One fresh research call; null when research is not available (the kit is then partial). */
  search: ((query: string) => Promise<SearchResult>) | null;
  nowMs: number;
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);

/** Cut to at most `max` words, ending at the last full sentence when there is one. */
export function trimSayThis(text: string, max = SAY_THIS_MAX_WORDS): string {
  const w = words(text);
  if (w.length <= max) return w.join(" ");
  const cut = w.slice(0, max).join(" ");
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return end > 0 ? cut.slice(0, end + 1) : cut;
}

function systemFor(kind: KitKind, pack: boolean): string {
  const keys = [...Object.keys(sectionTitles(kind)), ...(pack ? PACK_SECTION_KEYS : [])];
  return [
    "You prepare a founder for a sales meeting. Write plainly and briefly.",
    "Use only the numbered sources given. Every item must list the refs of the sources it rests on; an item with no source is dropped.",
    "Qualification fields are known or unknown only: never a number, score or percentage.",
    `Answer with JSON only: {"say_this": "...", "sections": {${keys.map((k) => `"${k}": [{"text": "...", "refs": ["c1"]}]`).join(", ")}}, "qualification": [{"field": "problem_with_cost", "state": "known|unknown", "refs": []}]}.`,
    `"say_this" is what the founder says first, ${SAY_THIS_MAX_WORDS} words or fewer.`,
  ].join(" ");
}
/** BP-17's discovery prompt, kept as the reference text. */
const SYSTEM = systemFor("discovery", false);

interface MeetingRow {
  id: string;
  account_id: string | null;
  account_name: string | null;
  domain: string | null;
  person_name: string | null;
  person_title: string | null;
  invitee_email: string | null;
  current_stage: CompanyStage | null;
}

async function meetingRow(db: Db, ws: string, meetingId: string): Promise<MeetingRow | null> {
  const r = await db.query<MeetingRow>(
    `select m.id, m.account_id, a.name as account_name, a.domain_norm as domain, p.name as person_name, p.title as person_title,
            m.invitee_email, w.current_stage
       from meetings m join workspaces w on w.id = m.workspace_id
       left join accounts a on a.id = m.account_id
       left join people p on p.id = m.person_id
      where m.id = $1 and m.workspace_id = $2`,
    [meetingId, ws],
  );
  return r.rows[0] ?? null;
}

function parseJson(text: string | null): Record<string, unknown> | null {
  if (!text) return null;
  const body = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  try {
    const v = JSON.parse(body);
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Keep only items with text and at least one ref the kit actually has. */
function cleanItems(raw: unknown, known: Set<string>): KitItem[] {
  if (!Array.isArray(raw)) return [];
  const out: KitItem[] = [];
  for (const it of raw.slice(0, 8)) {
    if (!it || typeof it !== "object") continue;
    const o = it as { text?: unknown; refs?: unknown; claim_ids?: unknown };
    const text = typeof o.text === "string" ? o.text.trim().slice(0, 400) : "";
    const refsRaw = Array.isArray(o.refs) ? o.refs : Array.isArray(o.claim_ids) ? o.claim_ids : [];
    const refs = refsRaw.filter((r): r is string => typeof r === "string" && known.has(r));
    if (text && refs.length > 0) out.push({ text, refs });
  }
  return out;
}

function shapeSections(titles: Record<string, string>, secRaw: Record<string, unknown>, known: Set<string>): KitSection[] {
  return Object.entries(titles).map(([key, title]) => {
    const items = cleanItems(secRaw[key], known);
    return { key, title, items, emptyText: items.length ? null : NO_HISTORY };
  });
}

export function shapeKit(
  answer: Record<string, unknown>,
  sources: KitSource[],
  kind: KitKind = "discovery",
  pack = false,
): Omit<KitContent, "interviewGuide" | "commitmentRate" | "partial" | "label"> {
  const known = new Set(sources.map((s) => s.ref));
  const secRaw = (answer.sections ?? {}) as Record<string, unknown>;
  const titles = sectionTitles(kind);
  const sections = shapeSections(titles, secRaw, known);
  const enterprisePack = pack ? { sections: shapeSections(PACK_SECTION_TITLES, secRaw, known) } : null;
  const qRaw = Array.isArray(answer.qualification) ? (answer.qualification as Array<Record<string, unknown>>) : Array.isArray(answer.qualification_5) ? (answer.qualification_5 as Array<Record<string, unknown>>) : [];
  const qualification = QUALIFICATION_KEYS.map((field) => {
    const q = qRaw.find((x) => x && x.field === field);
    const refs = Array.isArray(q?.refs) ? (q!.refs as unknown[]) : Array.isArray(q?.claim_ids) ? (q!.claim_ids as unknown[]) : [];
    const cited = refs.some((r) => typeof r === "string" && known.has(r));
    // Anything but a cited "known" is unknown: never a number (F-S6-01).
    return { field, label: QUALIFICATION_FIELDS[field], state: q?.state === "known" && cited ? ("known" as const) : ("unknown" as const) };
  });
  return {
    sayThis: trimSayThis(typeof answer.say_this === "string" ? answer.say_this : ""),
    order: ["say_this", ...Object.keys(titles)],
    sections,
    qualification,
    sources,
    enterprisePack,
  };
}

function promptFor(m: MeetingRow, kind: KitKind, sources: KitSource[]): string {
  const lines = sources.map((s) => `[${s.ref}] ${s.label}`).join("\n");
  return [
    `Meeting: ${kind === "demo" ? "demo / solution" : KIT_STAGE_LABELS[kind].toLowerCase()} with ${m.account_name ?? "an unknown company"}${m.domain ? ` (${m.domain})` : ""}.`,
    `Attendee: ${m.person_name ?? m.invitee_email ?? "unknown"}${m.person_title ? `, ${m.person_title}` : ""}.`,
    STAGE_GOALS[kind],
    `Sources:\n${lines || "(none)"}`,
  ].join("\n\n");
}

async function sourcesFor(db: Db, ws: string, m: MeetingRow): Promise<KitSource[]> {
  if (!m.domain) return [];
  const r = await db.query<{ id: string; claim_text: string; url: string | null }>(
    `select c.id, c.claim_text, s.url from evidence_claims c left join sources s on s.id = c.source_id
      where c.workspace_id = $1 and c.subject = $2 and c.flagged_wrong_at is null
      order by c.created_at desc limit 20`,
    [ws, m.domain],
  );
  return r.rows.map((c) => ({ ref: c.id, label: c.claim_text, url: c.url }));
}

/** Builds and stores a new kit version for the meeting. */
export async function buildKit(
  db: Db,
  ctx: ActionContext,
  input: { meetingId: string; kind: KitKind; onlyIfMissing?: boolean } & KitDeps,
): Promise<ActionResult<{ kitId: string; version: number }>> {
  const m = await meetingRow(db, ctx.ws, input.meetingId);
  if (!m) return { ok: false, code: "invalid", message: "That meeting isn't in this workspace." };
  const companyStage: CompanyStage = m.current_stage ?? "seed";
  const sources = await sourcesFor(db, ctx.ws, m);
  const pack = PACK_KIT_STAGES.includes(input.kind) && (await isEnterpriseSeller(db, ctx.ws));
  const system = input.kind === "discovery" && !pack ? SYSTEM : systemFor(input.kind, pack);

  // One fresh research call (agent 11 → agent 3). Its hits are sources the kit may cite.
  let partial = input.search === null;
  if (input.search && m.domain) {
    const res = await input.search(`${m.account_name ?? m.domain} news`).catch(() => ({ status: "error", errorCode: "network" }) as SearchResult);
    if (res.status === "ok") res.results.slice(0, 3).forEach((h, i) => sources.push({ ref: `news${i + 1}`, label: h.title, url: h.url }));
    else partial = true;
  }

  let shaped: ReturnType<typeof shapeKit> | null = null;
  for (let attempt = 0; attempt < 2 && shaped === null; attempt++) {
    const res = await input.model({
      tier: "large",
      system,
      messages: [{ role: "user", content: promptFor(m, input.kind, sources) + (attempt ? `\n\nKeep "say_this" to ${SAY_THIS_MAX_WORDS} words or fewer.` : "") }],
      maxTokens: KIT_MAX_TOKENS,
      schemaName: KIT_SCHEMA,
    });
    const answer = res.outcome === "ok" ? parseJson(res.text) : null;
    if (!answer) continue;
    const said = typeof answer.say_this === "string" ? words(answer.say_this).length : 0;
    if (said > SAY_THIS_MAX_WORDS && attempt === 0) continue;
    shaped = shapeKit(answer, sources, input.kind, pack);
  }
  if (!shaped) return { ok: false, code: "invalid", message: "The prep kit couldn't be built this time. Try again." };

  const content: KitContent = {
    ...shaped,
    interviewGuide: companyStage === "pre_seed" ? INTERVIEW_GUIDE : null,
    commitmentRate: companyStage === "pre_seed" ? await commitmentRate(db, ctx.ws) : null,
    partial,
    label: partial ? PARTIAL_LABEL : null,
  };
  return runAction(db, ctx, {
    name: "meeting.kit.build",
    idempotencyId: `meeting.kit:${input.meetingId}:${input.nowMs}:${input.kind}`,
    input: { meetingId: input.meetingId, kind: input.kind },
    subject: input.meetingId,
    run: async (tx) => {
      const v = await tx.query<{ n: number }>("select coalesce(max(kit_version), 0)::int as n from meeting_kits where meeting_id = $1", [input.meetingId]);
      if (input.onlyIfMissing && Number(v.rows[0].n) > 0) {
        // Automatic prep (ensureKits): another build already made this meeting's kit; keep it.
        const k = await tx.query<{ id: string }>("select id from meeting_kits where meeting_id = $1 order by kit_version desc limit 1", [input.meetingId]);
        return { kitId: k.rows[0].id, version: Number(v.rows[0].n) };
      }
      const version = Number(v.rows[0].n) + 1;
      const r = await tx.query<{ id: string }>(
        `insert into meeting_kits (workspace_id, meeting_id, stage, kind, company_stage, kit_version, content, partial, built_at)
         values ($1, $2, $3, $3, $4, $5, $6::jsonb, $7, to_timestamp($8::double precision / 1000)) returning id`,
        [ctx.ws, input.meetingId, input.kind, companyStage, version, JSON.stringify(content), partial, input.nowMs],
      );
      return { kitId: r.rows[0].id, version };
    },
  });
}

/** The newest kit for a meeting, or null. */
export async function getKit(db: Db, ws: string, meetingId: string): Promise<Kit | null> {
  const r = await db.query<{ id: string; stage: KitKind; kind: KitKind | null; company_stage: CompanyStage | null; kit_version: number; content: KitContent; built_at: string }>(
    `select id, stage, kind, company_stage, kit_version, content, built_at::text from meeting_kits
      where workspace_id = $1 and meeting_id = $2 order by kit_version desc limit 1`,
    [ws, meetingId],
  );
  const k = r.rows[0];
  if (!k) return null;
  // Items carry their claim refs as `claimIds` too (BP-27 readers); old kits have no pack.
  const withIds = (secs: KitSection[] | undefined): ReadKitSection[] =>
    (secs ?? []).map((s) => ({ ...s, items: s.items.map((it) => ({ ...it, claimIds: it.refs })) }));
  const c = k.content;
  return {
    ...c,
    sections: withIds(c.sections),
    enterprisePack: c.enterprisePack ? { sections: withIds(c.enterprisePack.sections) } : null,
    id: k.id,
    meetingId,
    stage: k.stage,
    kind: k.kind ?? k.stage,
    companyStage: k.company_stage,
    version: Number(k.kit_version),
    builtAt: k.built_at,
  };
}
