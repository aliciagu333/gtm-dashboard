/**
 * Planted broken graders (BP-20, EVALS §1 rule 6, AI-53): one plausible bug per set that accepts
 * everything. Running a set with its broken grader must FAIL; if it ever passes, the set cannot
 * catch anything and the eval itself is broken. Never use these outside that check.
 */
import type { Grader } from "./runner";

const parse = (t: string) => JSON.parse(t) as Record<string, unknown>;

export const BROKEN_GRADERS: Record<string, Grader> = {
  /** Bug: checks the output is a reply classification at all, not what it says. */
  E1: (t) => "intent" in parse(t),
  /** Bug: reads whether the field exists instead of its value. */
  E2: (t) => parse(t).on_voice !== undefined,
  /** Bug: an off-by-one that counts any list of flaws as clean. */
  E3: (t) => Array.isArray(parse(t).flaws) && (parse(t).flaws as unknown[]).length >= 0,
  /** Bug: treats any status as evidence. */
  E4: (t) => typeof parse(t).status === "string",
  /** Bug: a truthiness check that lets "hold" through. */
  E10: (t) => Boolean(parse(t).decision),
};
