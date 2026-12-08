// AI-50 re-test at BP-20: the reviewer is graded on E3 through the shared eval harness (k = 3,
// replayed cassettes, never a live model), its planted broken grader fails the run, and the
// reviewer and voice judge stay hold-only until the hand-run live E2 and E3 results are logged (D390).
//
// Module API: @/lib/evals/live
//   reviewerMayPass(live: { e2Kappa, e3FlawedCaught, e3GoodPassed, labelSource } | null) -> boolean
//     true only with founder labels, κ ≥ 0.7, 100% of E3 flawed caught and ≥ 90% of good passed.
import { describe, it, expect } from "vitest";
import { loadSet } from "@/lib/evals/sets";
import { runSet } from "@/lib/evals/runner";
import { reviewerMayPass } from "@/lib/evals/live";

describe("AI-50 (BP-20) reviewer on E3 through the eval harness", () => {
  it("E3 replays with k = 3 and passes with the reviewer grader; the broken grader fails", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md "a planted broken grader fails the run (AI-53)"
    const e3 = loadSet("E3");
    expect(e3.cases.filter((c) => c.expect === "fail").length).toBe(60);
    expect(e3.cases.filter((c) => c.expect === "pass").length).toBeGreaterThanOrEqual(50);
    const ok = await runSet({ set: "E3", cases: e3.cases, grader: e3.grader, replay: e3.replay, k: 3 });
    expect(ok.ok, ok.reasons.join("; ")).toBe(true);
    expect(ok.modelCalls).toBe(e3.cases.length * 3);
    const broken = await runSet({ set: "E3", cases: e3.cases, grader: e3.brokenGrader, replay: e3.replay, k: 3 });
    expect(broken.ok).toBe(false);
  });

  it("the reviewer stays hold-only until the live E2 and E3 bar is met on founder labels (D390)", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "until then the voice judge and reviewer stay hold-only"
    const met = { e2Kappa: 0.72, e3FlawedCaught: 1, e3GoodPassed: 0.92, labelSource: "founder" };
    expect(reviewerMayPass(null)).toBe(false);
    expect(reviewerMayPass(met)).toBe(true);
    expect(reviewerMayPass({ ...met, e2Kappa: 0.69 })).toBe(false);
    expect(reviewerMayPass({ ...met, e3FlawedCaught: 59 / 60 })).toBe(false);
    expect(reviewerMayPass({ ...met, e3GoodPassed: 0.88 })).toBe(false);
    expect(reviewerMayPass({ ...met, labelSource: "test-fixture" })).toBe(false);
  });
});
