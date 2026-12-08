/**
 * Three-state comparisons (BP-28, F-S7-04, LEARNING §3, D611). P(B > A) comes from BP-19's
 * Beta-Binomial (probBetter in ./stats): this file adds only the sample-size rules and the words,
 * never a second posterior (CC-09). Ahead at P ≥ 0.90, behind at P ≤ 0.10, only with 40 or more
 * trials in the smaller arm; under 20 it is "Too early to tell"; 20–39 is "no clear difference"
 * with both counts.
 */
import { countOf, probBetter } from "./stats";

export const COMPARISON_THRESHOLDS = { ahead: 0.9, behind: 0.1, minPerArm: 40, tooEarlyBelow: 20 } as const;

export type ComparisonState = "ahead" | "no_clear_difference" | "behind" | "too_early";

export function comparisonState(input: { pBBeatsA: number; nA: number; nB: number }): ComparisonState {
  const n = Math.min(input.nA, input.nB);
  if (!(n >= COMPARISON_THRESHOLDS.tooEarlyBelow)) return "too_early";
  if (n < COMPARISON_THRESHOLDS.minPerArm) return "no_clear_difference";
  if (input.pBBeatsA >= COMPARISON_THRESHOLDS.ahead) return "ahead";
  if (input.pBBeatsA <= COMPARISON_THRESHOLDS.behind) return "behind";
  return "no_clear_difference";
}

/** The plain words on screen. Counts always carry their denominator; never a % (UI rule). */
export function comparisonText(input: { pBBeatsA: number; nA: number; nB: number; eventsA: number; eventsB: number; locale?: string }): string {
  const locale = input.locale ?? "en-US";
  const counts = `${countOf(input.eventsA, input.nA, locale)} before vs ${countOf(input.eventsB, input.nB, locale)} now`;
  switch (comparisonState(input)) {
    case "too_early":
      return `Too early to tell (${counts})`;
    case "ahead":
      return `The new version is ahead (${counts})`;
    case "behind":
      return `The new version is behind (${counts})`;
    default:
      return `No clear difference yet (${counts})`;
  }
}

export function compareArms(
  a: { trials: number; events: number },
  b: { trials: number; events: number },
  // BP-19's P(B > A) is computed by numeric integration, so it is the same for every seed; the
  // seed and draw count are accepted for callers that pass them.
  _opts: { seed?: number; draws?: number } = {},
): { pBBeatsA: number; state: ComparisonState; nA: number; nB: number } {
  const pBBeatsA = probBetter(a, b);
  return { pBBeatsA, state: comparisonState({ pBBeatsA, nA: a.trials, nB: b.trials }), nA: a.trials, nB: b.trials };
}
