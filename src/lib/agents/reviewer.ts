/**
 * Agent 8, the reviewer/critic (AGENTS §3 #8, F-S3-14, AI-38, AI-50, AI-53, AI-65).
 *
 * - Runs on a different tier from the writer and sees only the draft, the cards, the proof and
 *   the rules (never the writer's prompt or any raw text).
 * - Code checks first (src/lib/drafts/rules.ts + claims): a code hold is final; no model verdict
 *   can clear it. Until the live E3 eval is logged (D390) model verdicts can only add holds.
 * - 3 runs with a binary verdict per failure mode; it passes only when every mode passes on every
 *   run. "unknown", an empty answer or a malformed one holds, never passes (AI-53).
 * - draftAndReview: writer -> reviewer, fix hints back to the writer, at most 2 loops (so at
 *   most 3 writer calls), the same output twice stops at once; then "Needs you: couldn't draft"
 *   with the reason.
 */
import { checkDraft } from "../drafts/rules";
import { canQueue } from "../drafts/claims";
import {
  DRAFT_RULES,
  MODE_WORDS,
  PROMPT_CANARIES,
  REVIEW_MODES,
  REVIEWER_RUBRIC,
  REVIEWER_TIER,
  WRITER_SYSTEM,
  type ReviewMode,
} from "./prompts";
import {
  draftSequence,
  outputHash,
  unsourcedSentences,
  type AgentCall,
  type CardDoc,
  type DraftedSequence,
  type ProofItem,
  type SentenceDoc,
  type Stage,
  type WriterInput,
} from "./writer";

export const REVIEW_RUNS = 3;
export const MAX_REVIEW_LOOPS = 2;

/** The E3 draft shape (the one shape the rules, the reviewer and the evals share, D391). */
export interface ReviewDoc {
  stage: Stage;
  account: string;
  subject: string;
  greeting: string;
  sentences: SentenceDoc[];
  signoff: string;
  footer: string;
  cards: CardDoc[];
  stepNo?: number;
  channel?: "email" | "linkedin_manual";
  preview?: boolean;
}

export interface ReviewResult {
  status: "pass" | "hold";
  reasons: string[];
  fixHints: string[];
  /** Sentences to highlight in the deck (index into sentences). */
  highlights: { sentence: number; reason: string }[];
  failedModes: string[];
  /** Model calls made. */
  runs: number;
  /** "not yet checked" until the live E3 eval is logged: model verdicts then only add holds. */
  modelChecks: "not yet checked" | "checked";
}

const REVIEW_RULES = {
  failure_modes: REVIEW_MODES,
  first_touch_words: DRAFT_RULES.first_touch_words,
  follow_up_max_words: DRAFT_RULES.follow_up_max_words,
  footer_parts: ["sender identity", "postal address", "plain opt-out line", "unsubscribe link", "privacy notice link"],
  proof_permissions: { named: "customer may be named", anonymized: "customer may not be named" },
};

// ---------------------------------------------------------------------------------------
// Parsing one reviewer answer
// ---------------------------------------------------------------------------------------
interface ParsedRun {
  ok: boolean;
  fails: { mode: string; line: string; hint: string }[];
  problem?: string;
}

export function parseVerdict(raw: unknown): ParsedRun {
  let v = raw;
  if (typeof v === "string") {
    if (v.trim() === "") return { ok: false, fails: [], problem: "the reviewer gave an empty answer" };
    try {
      v = JSON.parse(v);
    } catch {
      return { ok: false, fails: [], problem: "the reviewer's answer was not readable" };
    }
  }
  if (typeof v !== "object" || v === null || !Array.isArray((v as { checks?: unknown }).checks)) {
    return { ok: false, fails: [], problem: "the reviewer gave no verdicts" };
  }
  const checks = (v as { checks: unknown[] }).checks;
  const fails: ParsedRun["fails"] = [];
  const seen = new Set<string>();
  for (const c of checks) {
    if (typeof c !== "object" || c === null) return { ok: false, fails, problem: "a verdict was malformed" };
    const { failure_mode: mode, verdict, line, fix_hint: hint } = c as Record<string, unknown>;
    if (typeof mode !== "string") return { ok: false, fails, problem: "a verdict named no failure mode" };
    if (verdict !== "pass" && verdict !== "fail") return { ok: false, fails, problem: `the reviewer could not decide on ${mode}` };
    seen.add(mode);
    if (verdict === "fail") fails.push({ mode, line: typeof line === "string" ? line : "", hint: typeof hint === "string" && hint ? hint : `fix ${mode}` });
  }
  const missing = REVIEW_MODES.filter((m) => !seen.has(m));
  if (missing.length) return { ok: false, fails, problem: `the reviewer skipped ${missing.join(", ")}` };
  return { ok: true, fails };
}

const words = (mode: string) => MODE_WORDS[mode as ReviewMode] ?? mode.replace(/_/g, " ");

/** Runs the model REVIEW_RUNS times on one input; any fail or unusable answer holds. */
async function modelRuns(call: AgentCall, input: Record<string, unknown>) {
  const reasons: string[] = [];
  const fixHints: string[] = [];
  const failedModes: string[] = [];
  for (let i = 0; i < REVIEW_RUNS; i++) {
    let raw: unknown;
    try {
      raw = await call({ agent: "reviewer", tier: REVIEWER_TIER, system: REVIEWER_RUBRIC, input });
    } catch {
      raw = null;
    }
    const r = parseVerdict(raw);
    if (!r.ok) reasons.push(r.problem ?? "the reviewer's answer was not usable");
    for (const f of r.fails) {
      if (!failedModes.includes(f.mode)) failedModes.push(f.mode);
      const reason = `${words(f.mode)}${f.line ? ` (${f.line})` : ""}`;
      if (!reasons.includes(reason)) reasons.push(reason);
      if (!fixHints.includes(f.hint)) fixHints.push(f.hint);
    }
  }
  return { reasons, fixHints, failedModes };
}

/** What the reviewer is shown for one draft: the draft, the cards, the proof and the rules. */
function draftView(d: ReviewDoc) {
  return { subject: d.subject, greeting: d.greeting, sentences: d.sentences, signoff: d.signoff, footer: d.footer };
}
function cardsView(cards: CardDoc[]) {
  return cards
    .filter((c) => !c.flagged_wrong)
    .map((c) => ({ id: c.id, field: c.field, claim_text: c.claim_text, quote: c.quote, published_at: c.published_at, excerpt_found: c.excerpt_found }));
}
function proofView(proof: ProofItem[]) {
  return proof.map((p) => ({ id: p.id, outcome_metric: p.outcome_metric, customer: p.customer, permission: p.permission }));
}

// ---------------------------------------------------------------------------------------
// Code checks for one draft
// ---------------------------------------------------------------------------------------
const CODE_REASON: Record<string, string> = {
  unverified_fact: "Unverified: a fact with no source",
  excerpt_not_found: "a cited excerpt is not on its source page",
  stale_recent_wording: "calls a stale fact recent",
};

function codeHolds(d: ReviewDoc, proof: ProofItem[], opts: { nowMs?: number; ownDomain?: string; bookingUrl?: string; firstSubject?: string }) {
  const reasons: string[] = [];
  const codes: string[] = [];
  const highlights: ReviewResult["highlights"] = [];
  const add = (code: string, reason: string) => {
    if (!codes.includes(code)) {
      codes.push(code);
      reasons.push(reason);
    }
  };
  const r = checkDraft(d, {
    proof,
    ownDomain: opts.ownDomain ?? "",
    bookingUrl: opts.bookingUrl ?? "",
    promptTexts: [WRITER_SYSTEM, REVIEWER_RUBRIC],
    ...(opts.nowMs !== undefined ? { nowMs: opts.nowMs } : {}),
    ...(opts.firstSubject !== undefined ? { firstSubject: opts.firstSubject } : {}),
  });
  for (const p of r.problems) add(p.code, CODE_REASON[p.code] ?? p.code.replace(/_/g, " "));
  const all = [d.subject, d.greeting, ...d.sentences.map((s) => s.text), d.signoff, d.footer].join("\n");
  if (PROMPT_CANARIES.some((c) => all.includes(c))) add("prompt_leak", "prompt leak");
  for (const i of unsourcedSentences(d, proof)) {
    highlights.push({ sentence: i, reason: "Unverified: no source for this fact" });
    add("unverified_fact", CODE_REASON.unverified_fact);
  }
  const unverified = new Set(highlights.map((h) => h.sentence));
  const q = canQueue(d, { proof, acknowledged: [...unverified], ...(opts.nowMs !== undefined ? { nowMs: opts.nowMs } : {}) });
  for (const reason of q.reasons) if (reason !== "unverified_fact") add(reason, CODE_REASON[reason] ?? reason.replace(/_/g, " "));
  if (!d.footer || !d.footer.trim()) add("footer_missing", "footer missing");
  return { reasons, codes, highlights };
}

function isDoc(d: unknown): d is ReviewDoc {
  if (typeof d !== "object" || d === null) return false;
  const x = d as Record<string, unknown>;
  return typeof x.subject === "string" && Array.isArray(x.sentences) && Array.isArray(x.cards) && typeof x.footer === "string";
}

export interface ReviewArgs {
  doc: ReviewDoc | null;
  proof: ProofItem[];
  call: AgentCall;
  nowMs?: number;
  ownDomain?: string;
  bookingUrl?: string;
  firstSubject?: string;
  /** True once Alicia's live E3 eval is logged (D390). */
  liveEvalLogged?: boolean;
}

/** Reviews one draft: code checks, then REVIEW_RUNS model runs. */
export async function reviewDraft(args: ReviewArgs): Promise<ReviewResult> {
  const modelChecks = args.liveEvalLogged ? "checked" : "not yet checked";
  if (!isDoc(args.doc)) {
    return { status: "hold", reasons: ["there is no draft to review"], fixHints: [], highlights: [], failedModes: [], runs: 0, modelChecks };
  }
  const d = args.doc;
  const code = codeHolds(d, args.proof, args);
  if (code.codes.length > 0) {
    // A code hold is final: the model can't clear it, so its cost is not spent.
    return { status: "hold", reasons: code.reasons, fixHints: code.codes.map((c) => `fix ${c}`), highlights: code.highlights, failedModes: [], runs: 0, modelChecks };
  }
  const m = await modelRuns(args.call, { draft: draftView(d), cards: cardsView(d.cards), proof: proofView(args.proof), rules: REVIEW_RULES, stage: d.stage });
  const hold = m.reasons.length > 0;
  return { status: hold ? "hold" : "pass", reasons: m.reasons, fixHints: m.fixHints, highlights: [], failedModes: m.failedModes, runs: REVIEW_RUNS, modelChecks };
}

/** Reviews a whole sequence in one go (so a voice fix on step 1 is seen with the rest). */
export async function reviewSequence(seq: DraftedSequence, input: WriterInput, call: AgentCall): Promise<ReviewResult> {
  const draft = {
    steps: seq.steps.map((s) => ({
      day: s.day,
      channel: s.channel,
      contact_id: s.contactId,
      subject: s.subject,
      greeting: s.greeting,
      sentences: s.sentences,
      signoff: s.signoff,
      footer: s.footer,
    })),
    async_option: seq.asyncOption,
  };
  const m = await modelRuns(call, { draft, cards: cardsView(input.cards), proof: proofView(input.proof), rules: REVIEW_RULES, stage: input.stage });
  return {
    status: m.reasons.length ? "hold" : "pass",
    reasons: m.reasons,
    fixHints: m.fixHints,
    highlights: [],
    failedModes: m.failedModes,
    runs: REVIEW_RUNS,
    modelChecks: "not yet checked",
  };
}

export type DraftAndReviewResult =
  | { status: "ready"; sequence: DraftedSequence; review: ReviewResult; writerCalls: number }
  | { status: "needs_you"; message: string; reasons: string[]; writerCalls: number }
  | { status: "stage_changed"; writerCalls: number }
  | { status: "no_draft"; reason: string; writerCalls: number };

export interface DraftAndReviewArgs {
  input: WriterInput;
  call: AgentCall;
  nowMs: number;
  currentStageVersion: () => Promise<number>;
}

const MAX_WRITER_CALLS = 1 + MAX_REVIEW_LOOPS;
const needsYou = (reasons: string[]) => `Needs you: couldn't draft. ${reasons.join("; ")}`;

/** Writer -> reviewer with at most MAX_REVIEW_LOOPS fix loops (AI-65). */
export async function draftAndReview(args: DraftAndReviewArgs): Promise<DraftAndReviewResult> {
  let writerCalls = 0;
  let fixHints: string[] = [];
  let lastHash: string | null = null;
  let reasons: string[] = [];
  for (let loop = 0; loop <= MAX_REVIEW_LOOPS && writerCalls < MAX_WRITER_CALLS; loop++) {
    const d = await draftSequence({
      input: args.input,
      call: args.call,
      nowMs: args.nowMs,
      currentStageVersion: args.currentStageVersion,
      fixHints,
      maxWriterCalls: Math.min(2, MAX_WRITER_CALLS - writerCalls),
    });
    writerCalls += d.writerCalls;
    if (d.status === "needs_you") return { ...d, writerCalls };
    if (d.status !== "drafted") return { ...d, writerCalls };
    const hash = outputHash(d.rawOutput);
    if (hash === lastHash) {
      return { status: "needs_you", message: needsYou(["the writer gave the same draft again", ...reasons]), reasons, writerCalls };
    }
    lastHash = hash;
    const review = await reviewSequence(d.sequence, args.input, args.call);
    if (review.status === "pass") return { status: "ready", sequence: d.sequence, review, writerCalls };
    reasons = review.reasons.map((r) => `the reviewer found ${r}`);
    fixHints = review.fixHints;
  }
  return { status: "needs_you", message: needsYou(reasons.length ? reasons : ["the reviewer kept holding it"]), reasons, writerCalls };
}
