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
// Pointed at the real exports (D616): BP-19's canary works per bucket and per lesson, so BP-28
// ties a proposal to it in src/lib/proposals/canary-link.ts (BP-19 bucket `config:<key>`); BP-19
// has no digest function by that name, so the digest rows come from BP-28's variantDigest, which
// uses BP-19's posteriorSummary. BP-19's display tiers range/percent read counts_range/percent_range here.
import { posteriorSummary as bp19Summary } from "@/lib/learning/stats";
export { CANARY_MAX_SHARE } from "@/lib/learning/canary";
export {
  configCanaryStatus as canaryStatus,
  proposalRollbackCheck as checkRollback,
  keepProposalChange as keepChange,
  undoProposalChange as undoChange,
  configVersionForNewSequence as versionForNewSequence,
} from "@/lib/proposals/canary-link";
import { variantDigest } from "@/lib/learning/variant-detail";
/** The digest rows; typed loosely as the tests-first draft read them (`row[k]` after a find). */
export const lastWeekDigest = variantDigest as (...a: Parameters<typeof variantDigest>) => Promise<{ variants: any[] }>;
const TIER = { too_early: "too_early", range: "counts_range", percent: "percent_range" } as const;
export function posteriorSummary(input: { trials: number; events: number }) {
  const s = bp19Summary(input);
  return { ...s, display: TIER[s.display.tier] };
}

/** Where BP-19's canary lives: BP-28's proposal code must import it (CC-09 static check). */
export const CANARY_MODULE = "@/lib/learning/canary";
/** BP-28's own code directories checked for a second canary/rollback/stats implementation. */
export const BP28_SRC = ["src/lib/proposals", "src/lib/learning/compare.ts", "src/lib/learning/variant-detail.ts"];
