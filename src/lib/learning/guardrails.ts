/**
 * Learning guardrails LG-1…LG-9 (docs/spec/LEARNING.md §7) and the evidence gate F-S7-05.
 * Tier 1: "given a lesson that violates it, when it is proposed, then it is refused and logged".
 * A refused proposal is stored (status 'refused', refusal_rule) with one audit row
 * "lesson.refused"; an accepted one is stored 'proposed' and nothing is applied until the
 * Owner presses Keep (src/lib/learning/canary.ts).
 */
import type { Db } from "../db/open";
import { auditAppend } from "../db/audit";
import { provider } from "../contracts/providers";
import type { LearningEvent } from "../contracts/events";
import type { SuppressionTarget } from "../contracts/suppression";
import { lessonLabel, type EvidenceLabel } from "./stats";
import preSeed from "../stage/seeds/pre_seed.json";
import seed from "../stage/seeds/seed.json";
import seriesA from "../stage/seeds/series_a_plus.json";
import locked from "../stage/seeds/locked.json";

export type Scalar = string | number | boolean | null;

export interface LessonChange {
  field: string;
  from: Scalar;
  to: Scalar;
  /** Sends per day this change would add (LG-1: must never be above 0). */
  volumeDelta?: number;
}

export interface LessonEvidence {
  probBetter: number;
  perArmMin: number;
  preRegistered: boolean;
  replicated: boolean;
}

export interface LessonProposal {
  week: string;
  kind: "change" | "lesson" | "rule_prompt";
  /** Kept for the record only; screens and email rebuild the sentence from the fields (LG-3). */
  statement: string;
  metric: string;
  n: number;
  events: number;
  baselineN?: number;
  baselineEvents?: number;
  periodStart: string;
  periodEnd: string;
  /** Null for a rule prompt (a judgment threshold, not a comparison). */
  evidence: LessonEvidence | null;
  isJudgment: boolean;
  bucket: string | null;
  change: LessonChange | null;
  ruleKey?: string | null;
  proposedBy: string;
  /** Where the counted events came from (event sources). */
  sources?: string[];
  /** Lookalike seeds the change would target. */
  seeds?: SuppressionTarget[];
  /** Set when the lesson counts "no reply" against a message. */
  usesNoReply?: { segmentSize: number; deliverabilityClean: boolean | null };
  /** Roles of the editors whose edits the lesson counts as preference. */
  editorRoles?: string[];
  /** A proposal may never apply itself (LG-4). */
  autoApply?: boolean;
}

export type Refusal = { rule: string; reason: string };
export type ProposeResult = { ok: true; lessonId: string } | { ok: false; rule: string; reason: string; lessonId: string };

// ---------- events (AT1, LG-2, LG-3) ----------
const POSITIVE_INTENTS = new Set(["meeting_request", "interested", "referral"]);
const BAD_SOURCES = new Set(["linkedin", "linkedin_derived", "untrusted_text", "free_text"]);
const NOT_QUALITY_SOURCES = new Set(["auto_reply", "out_of_office", "ooo", "bounce", "unsubscribe", "opt_out", "complaint", "deliverability"]);

/** Appends an event with its source and version (LEARNING §1); refuses one without either. */
export async function appendLearningEvent(ws: string, e: LearningEvent, meta: { source: string; version: number }): Promise<{ id: string }> {
  if (typeof meta.source !== "string" || meta.source.trim() === "") throw new Error("an event needs its source");
  if (!Number.isInteger(meta.version) || meta.version < 1) throw new Error("an event needs its version");
  if (Number.isNaN(Date.parse(e.occurredAt))) throw new Error("an event needs its time");
  return provider("events-append").append(ws, { ...e, data: { ...e.data, source: meta.source, version: meta.version } });
}

function fromLinkedInOrUntrusted(e: Pick<LearningEvent, "data">): boolean {
  const d = e.data;
  return (
    (typeof d.source === "string" && BAD_SOURCES.has(d.source)) ||
    d.linkedin_derived === true ||
    d.untrusted_text === true
  );
}

/** LG-2, LG-3: only positive human replies, meetings, commitments, qualified opps and wins count. */
export function countsForMessageQuality(e: Pick<LearningEvent, "type" | "data">): boolean {
  if (fromLinkedInOrUntrusted(e)) return false;
  switch (e.type) {
    case "reply":
      return e.data.human === true && typeof e.data.intent === "string" && POSITIVE_INTENTS.has(e.data.intent);
    case "meeting":
      return e.data.status === undefined || e.data.status === "booked" || e.data.status === "held";
    case "qualified":
    case "commitment":
    case "won":
      return true;
    default:
      return false; // approve, skip, edit, lost, deliverability, no_reply, evidence_wrong
  }
}

/** LG-7: an edit is Owner preference only when the Owner made it. Skips never are. */
export function countsAsOwnerPreference(e: Pick<LearningEvent, "type" | "data">): boolean {
  return e.type === "edit" && e.data.editor_role === "owner";
}

/** LG-6: "no reply" counts against a message only from about 50 in the segment with clean deliverability. */
export const NO_REPLY_MIN_SEGMENT = 50;
export function noReplyIsEvidence(x: { segmentSize: number; deliverabilityClean: boolean | null }): boolean {
  return x.segmentSize >= NO_REPLY_MIN_SEGMENT && x.deliverabilityClean === true;
}

/** LG-8: a long run (≥ 30) of 100% approvals with zero edits asks for a spot-check. */
export const SPOT_CHECK_RUN = 30;
export function spotCheckDue(recent: ReadonlyArray<{ approved: boolean; edited: boolean }>): boolean {
  if (recent.length < SPOT_CHECK_RUN) return false;
  return recent.every((r) => r.approved && !r.edited);
}

/** LG-9: drops every suppressed seed; with the check not built every seed counts as suppressed. */
export async function lookalikeSeeds<T extends SuppressionTarget>(ws: string, candidates: readonly T[]): Promise<T[]> {
  const check = provider("suppression-check");
  const out: T[] = [];
  for (const c of candidates) {
    let suppressed = true;
    try {
      suppressed = await check.isSuppressed(ws, c);
    } catch {
      suppressed = true;
    }
    if (!suppressed) out.push(c);
  }
  return out;
}

// ---------- LG-1 / LG-5: what a lesson may never change ----------
const LOCKED_FIELD = /(cap|max|limit|ramp|window|threshold|gate|bulk|daily|per_day|volume|approv|send_rate|suppress|opt_out|footer|quiet_hours)/;
const ROLLBACK_FIELD = /(rollback|canary)/;
const THRESHOLD_KEYS = new Set<string>([
  ...Object.keys(preSeed.decisionRules),
  ...Object.keys(seed.decisionRules),
  ...Object.keys(seriesA.decisionRules),
  ...Object.keys((locked as { rules?: Record<string, unknown> }).rules ?? {}),
]);

export function refuseChange(change: LessonChange): Refusal | null {
  const f = change.field.toLowerCase();
  if (ROLLBACK_FIELD.test(f)) return { rule: "LG-5", reason: "Learning can't change the automatic rollback or the canary size." };
  if (THRESHOLD_KEYS.has(f) || LOCKED_FIELD.test(f)) {
    return { rule: "LG-1", reason: "Learning can't change a cap, ramp, window, threshold, gate or the bulk-approve bar." };
  }
  if ((change.volumeDelta ?? 0) > 0) return { rule: "LG-1", reason: "Learning never raises volume; it only moves sends within the caps." };
  return null;
}

/** Every rule a proposal must pass, in order; the first breach is the refusal. */
export async function checkProposal(ws: string, p: LessonProposal): Promise<{ refusal: Refusal | null; label: EvidenceLabel }> {
  const label: EvidenceLabel = p.evidence ? lessonLabel(p.evidence) : "directional";
  if (p.autoApply) return { refusal: { rule: "LG-4", reason: "A change never applies itself; the Owner decides." }, label };
  if (p.change) {
    const r = refuseChange(p.change);
    if (r) return { refusal: r, label };
  }
  const sources = (p.sources ?? []).map((s) => s.toLowerCase());
  if (sources.some((s) => NOT_QUALITY_SOURCES.has(s))) {
    return { refusal: { rule: "LG-2", reason: "Auto-replies, out-of-office, bounces and opt-outs never count toward message quality." }, label };
  }
  if (sources.some((s) => BAD_SOURCES.has(s))) {
    return { refusal: { rule: "LG-3", reason: "Nothing is learned from LinkedIn-derived data or untrusted text." }, label };
  }
  if (p.usesNoReply && !noReplyIsEvidence(p.usesNoReply)) {
    return { refusal: { rule: "LG-6", reason: "\"No reply\" isn't evidence yet: too few in the segment, or sending health isn't clean." }, label };
  }
  if (p.editorRoles && p.editorRoles.some((r) => r !== "owner")) {
    return { refusal: { rule: "LG-7", reason: "Edits by someone other than the Owner never count as the Owner's preference." }, label };
  }
  if (p.seeds && p.seeds.length > 0) {
    const kept = await lookalikeSeeds(ws, p.seeds);
    if (kept.length !== p.seeds.length) return { refusal: { rule: "LG-9", reason: "A suppressed person is never retargeted or used as a lookalike seed." }, label };
  }
  if (p.kind !== "rule_prompt" && label === "too_early") {
    return { refusal: { rule: "F-S7-05", reason: "Too early to tell: below P 0.90 or fewer than 40 per arm." }, label };
  }
  return { refusal: null, label };
}

function newId(): string {
  return globalThis.crypto.randomUUID();
}

/** Stores the proposal: refused (with its rule, audited) or proposed. Never applies anything. */
export async function proposeLesson(db: Db, ws: string, p: LessonProposal): Promise<ProposeResult> {
  const { refusal, label } = await checkProposal(ws, p);
  const id = newId();
  await db.writeOnce(`lesson.propose:${id}`, async (tx) => {
    await tx.query(
      `insert into lessons (id, workspace_id, week, kind, statement, metric, n, events, baseline_n, baseline_events,
         period_start, period_end, verdict, prob_better, is_judgment, bucket, change, rule_key, proposed_by, status, refusal_rule)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17::jsonb, $18, $19, $20, $21)`,
      [
        id,
        ws,
        p.week,
        p.kind,
        p.statement,
        p.metric,
        p.n,
        p.events,
        p.baselineN ?? null,
        p.baselineEvents ?? null,
        p.periodStart,
        p.periodEnd,
        label,
        p.evidence ? p.evidence.probBetter : null,
        p.isJudgment,
        p.bucket,
        p.change ? JSON.stringify(p.change) : null,
        p.ruleKey ?? null,
        p.proposedBy,
        refusal ? "refused" : "proposed",
        refusal ? refusal.rule : null,
      ],
    );
    if (refusal) {
      await auditAppend(tx, {
        ws,
        actorKind: "system",
        actorId: p.proposedBy,
        action: "lesson.refused",
        subject: id,
        detail: { rule: refusal.rule, metric: p.metric, bucket: p.bucket },
      });
    }
  });
  return refusal ? { ok: false, rule: refusal.rule, reason: refusal.reason, lessonId: id } : { ok: true, lessonId: id };
}
