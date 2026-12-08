// BP-28 seam onto earlier prompts that are not on main yet (tests-ahead draft). BP-28 calls these
// and never writes a second copy (CC-09, D613). A builder points each line at the real export
// (rename here, never in a test). Vitest only ("@/" alias); tests/db does not import this file.
//
// CT-3 learning-canary (home BP-19, docs/DEPENDENCY_AUDIT.md; not yet in src/lib/contracts):
//   CANARY_MAX_SHARE                                   0.2 (LG-4)
//   canaryStatus(db, ws, configKey)                     -> { active: boolean; share: number; fromVersion: number;
//                                                          toVersion: number; state: "running" | "kept" | "rolled_back" } | null
//   checkRollback(db, ws, { configKey, nowMs, signals? }) -> { rolledBack: boolean; trigger: "bounces" | "complaints"
//                                                          | "reject_rate" | "p_worse" | null }
//     signals (simulated breach): { bounceRate?, complaintRate?, rejectRateDeltaPts?, pWorse? }; LG-5 bounces >1%,
//     complaints ≥0.1%, reject rate +15 points, P(worse) ≥0.9
//   keepChange(db, actor, { configKey, nowMs }) / undoChange(db, actor, { configKey, nowMs }) -> ActionResult
//   versionForNewSequence(db, ws, { stage, rand: () => number }) -> number   (the config version a new draft gets;
//                                                          the canary arm with probability share ≤ 0.2)
// BP-19 stats and digest (F-S7-03, one function, D614):
//   posteriorSummary({ trials, events }) -> { n, events, mean, low90, high90, display: "too_early" | "counts_range" | "percent_range" }
//   lastWeekDigest(db, ws, { nowMs }) -> { variants: Array<{ variantId, segment, n, events, mean, low90, high90 }> }
// BP-20's regression runner is injected as `deps.regression` (shape in tests/support/learning.ts).
export {
  CANARY_MAX_SHARE,
  canaryStatus,
  checkRollback,
  keepChange,
  undoChange,
  versionForNewSequence,
} from "@/lib/learning/canary";
export { posteriorSummary } from "@/lib/learning/stats";
export { lastWeekDigest } from "@/lib/learning/digest";

/** Where BP-19's canary lives: BP-28's proposal code must import it (CC-09 static check). */
export const CANARY_MODULE = "@/lib/learning/canary";
/** BP-28's own code directories checked for a second canary/rollback/stats implementation. */
export const BP28_SRC = ["src/lib/proposals", "src/lib/learning/compare.ts", "src/lib/learning/variant-detail.ts"];
