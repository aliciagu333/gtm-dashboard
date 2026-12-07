/**
 * Model output schemas for the research engine (AI-08, AI-09, AI-10, AI-46). Every model answer
 * is validated in code: enums are matched case-insensitively to their canonical value and
 * anything else is refused, never guessed; numbers out of range are refused, never clamped; the
 * criteria answer is an array of {criterion, state, card_ids}, never a map. N is never read
 * from the model: met_count is accepted only to be checked, then ignored (AI-46).
 */
import { z } from "zod";

// No code generation (SEC-11): the page's CSP and Trusted Types block eval and new Function, and
// zod's speed-up probe (`Function("")`) would log a blocked-script error on every page that loads
// these schemas. Plain checking is just as strict.
z.config({ jitless: true });

export const CRITERION_STATES = ["met", "not_met", "unknown"] as const;
export type CriterionState = (typeof CRITERION_STATES)[number];

export const TIERS = ["A", "B", "C", "D"] as const;
export type Tier = (typeof TIERS)[number];

/** "a", " Tier B ", "tier c" -> the canonical tier; anything else -> null (never a guess). */
export function parseTier(raw: string): Tier | null {
  const m = /^\s*(?:tier\s+)?([a-d])\s*$/i.exec(raw);
  return m ? (m[1].toUpperCase() as Tier) : null;
}

const lowerEnum = <T extends readonly [string, ...string[]]>(values: T) =>
  z.string().max(40).transform((s) => s.toLowerCase()).pipe(z.enum(values));

/** One criterion result from the researcher's judge (agent 3) for the active 10-criteria rubric. */
export const CriterionResultSchema = z.object({
  criterion: z.number().int().min(1).max(10),
  state: lowerEnum(CRITERION_STATES),
  card_ids: z.array(z.string().min(1).max(64)).max(10),
});

export const JudgeOutputSchema = z
  .object({
    results: z.array(CriterionResultSchema).length(10),
    met_count: z.number().int().min(0).max(10).optional(),
  })
  .refine((o) => new Set(o.results.map((r) => r.criterion)).size === 10, { message: "each criterion once" });
export type JudgeOutput = z.infer<typeof JudgeOutputSchema>;

/** The planner's search queries for one topic (agent 3 step 1). */
export const PlanOutputSchema = z.object({
  queries: z.array(z.string().trim().min(2).max(200)).min(1).max(3),
});

/** Agent 4's small-model judge: does the quote support the criterion? */
export const VerifyOutputSchema = z.object({ answer: lowerEnum(["yes", "no", "cant_tell"] as const) });

/** Agent 16: the facts the founder's best (or closed-won) customers share. */
export const PatternOutputSchema = z.object({
  facts: z.array(z.object({ text: z.string().trim().min(3).max(200) })).min(1).max(8),
});
