/**
 * Skeleton allocation (LEARNING §3, D541): Thompson sampling over the stage skeletons A / B / C
 * with a 30% uniform floor split across the arms (10% each with three), so every arm keeps
 * getting tried. Pre-seed offers one arm (it tests hypotheses, never wording). The chosen arm
 * and the probability used are written to sequences.skeleton_id / arm_prob; every sequence is
 * still Owner-approved. Randomness is injected so tests are deterministic.
 */
import type { CompanyStage } from "../contracts/stage-config";
import { betaCdf } from "./stats";

export interface Arm {
  id: string;
  trials: number;
  successes: number;
}

export const FLOOR_TOTAL = 0.3;
export const SKELETONS = ["A", "B", "C"] as const;

/** Probability each arm is best (by integration), mixed with the uniform floor. */
export function armProbabilities(arms: readonly Arm[], prior = { a: 1, b: 29 }): Record<string, number> {
  const k = arms.length;
  if (k === 0) return {};
  if (k === 1) return { [arms[0].id]: 1 };
  const N = 600;
  const best = arms.map(() => 0);
  const params = arms.map((a) => ({ a: prior.a + a.successes, b: prior.b + Math.max(0, a.trials - a.successes) }));
  for (let i = 0; i < N; i++) {
    const x = (i + 0.5) / N;
    // density of arm j at x times the chance every other arm is below x
    for (let j = 0; j < k; j++) {
      const pj = params[j];
      const h = 1e-4;
      const dens = (betaCdf(Math.min(1, x + h), pj.a, pj.b) - betaCdf(Math.max(0, x - h), pj.a, pj.b)) / (2 * h);
      let others = 1;
      for (let o = 0; o < k; o++) if (o !== j) others *= betaCdf(x, params[o].a, params[o].b);
      best[j] += (dens * others) / N;
    }
  }
  const total = best.reduce((s, v) => s + v, 0) || 1;
  const out: Record<string, number> = {};
  arms.forEach((a, j) => {
    out[a.id] = FLOOR_TOTAL / k + (1 - FLOOR_TOTAL) * (best[j] / total);
  });
  return out;
}

export interface SkeletonChoice {
  skeletonId: string;
  armProb: number;
}

/** Picks the skeleton for a new sequence; `rand` returns a number in [0, 1). */
export function chooseSkeleton(input: { stage: CompanyStage; arms?: readonly Arm[]; rand: () => number }): SkeletonChoice {
  if (input.stage === "pre_seed") return { skeletonId: "A", armProb: 1 };
  const arms = input.arms && input.arms.length ? input.arms : SKELETONS.map((id) => ({ id, trials: 0, successes: 0 }));
  const probs = armProbabilities(arms);
  const r = input.rand();
  let acc = 0;
  for (const a of arms) {
    acc += probs[a.id];
    if (r < acc) return { skeletonId: a.id, armProb: probs[a.id] };
  }
  const last = arms[arms.length - 1];
  return { skeletonId: last.id, armProb: probs[last.id] };
}
