/**
 * The canary arm for an `unverified` prompt or model version (BP-20, D552). BP-19 owns
 * `sequences.canary` and the LG-5 rollback; this is the evals-side rule only: an unverified
 * version runs only as the canary arm, on at most 20% of new sequences, drawn per new sequence.
 */
export const CANARY_MAX_SHARE = 0.2;

export type Arm = "canary" | "control";

/** `draw` is a uniform number in [0, 1) drawn once per new sequence. */
export function assignArm({ unverifiedVersion, draw }: { unverifiedVersion: boolean; draw: number }): Arm {
  if (!unverifiedVersion) return "control";
  return draw >= 0 && draw < CANARY_MAX_SHARE ? "canary" : "control";
}
