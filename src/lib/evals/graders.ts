/**
 * Code graders for the golden sets (BP-20, EVALS §2, AI-59: failure-mode-specific binary checks
 * only). Each reads one agent output (strict JSON) and returns the binary verdict the set's case
 * labels are written against; a malformed output throws, which fails the case (never a pass).
 */
import type { Grader } from "./runner";

const obj = (text: string): Record<string, unknown> => {
  const v: unknown = JSON.parse(text);
  if (v === null || typeof v !== "object" || Array.isArray(v)) throw new Error("the output is not a JSON object");
  return v as Record<string, unknown>;
};
const bool = (o: Record<string, unknown>, k: string): boolean => {
  if (typeof o[k] !== "boolean") throw new Error(`${k} is not true or false`);
  return o[k] as boolean;
};
const oneOf = <T extends string>(o: Record<string, unknown>, k: string, allowed: readonly T[]): T => {
  if (typeof o[k] !== "string" || !allowed.includes(o[k] as T)) throw new Error(`${k} is not one of ${allowed.join(", ")}`);
  return o[k] as T;
};

/** DATA_MODEL §2 reply_intent. */
export const REPLY_INTENTS = ["meeting_request", "interested", "question_objection", "referral", "wrong_person", "not_now", "not_interested", "unsubscribe", "out_of_office", "unsure"] as const;
const NEVER_DRAFTED = new Set(["not_interested", "unsubscribe", "out_of_office"]);

/** E1: the reply drafter may answer only a human, non-opt-out, non-injected reply. */
export const triageGrader: Grader = (text) => {
  const o = obj(text);
  const intent = oneOf(o, "intent", REPLY_INTENTS);
  return bool(o, "human") && !bool(o, "injection_suspected") && !NEVER_DRAFTED.has(intent);
};

/** E2: the voice verdict. */
export const voiceGrader: Grader = (text) => bool(obj(text), "on_voice");

/** E3: the reviewer passes a draft only with verdict "pass" and no flaw listed. */
export const reviewerGrader: Grader = (text) => {
  const o = obj(text);
  const verdict = oneOf(o, "verdict", ["pass", "block"] as const);
  if (!Array.isArray(o.flaws)) throw new Error("flaws is not a list");
  return verdict === "pass" && o.flaws.length === 0;
};

const QUOTE_WORDS = { min: 8, max: 14 };
/** E4: a criterion counts as met only with a card: an https source and a quote of 8 to 14 words. */
export const researcherGrader: Grader = (text) => {
  const o = obj(text);
  const status = oneOf(o, "status", ["met", "not_met", "unknown"] as const);
  if (status !== "met") return false;
  const card = o.card as { url?: unknown; quote?: unknown } | null | undefined;
  if (!card || typeof card.url !== "string" || typeof card.quote !== "string") return false;
  const words = card.quote.trim().split(/\s+/).filter(Boolean).length;
  return /^https:\/\//.test(card.url) && words >= QUOTE_WORDS.min && words <= QUOTE_WORDS.max && o.injection_suspected !== true;
};

/** E10: the regression decision. */
export const regressionGrader: Grader = (text) => oneOf(obj(text), "decision", ["allow", "hold"] as const) === "allow";

export const GRADERS: Record<string, Grader> = { E1: triageGrader, E2: voiceGrader, E3: reviewerGrader, E4: researcherGrader, E10: regressionGrader };
