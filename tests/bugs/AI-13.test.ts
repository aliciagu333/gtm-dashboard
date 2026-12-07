// AI-13: behaviour drift on the same pinned model ID. There is no nightly job (D551): drift is
// found by comparing hand-run weekly live results that are stored per set and model ID.
//
// Module API this test fixes for the builder:
//   @/lib/evals/drift
//     compareLiveRuns(prev, cur) with { set, modelId, promptHash, passRate (0..1), runAt }
//       -> { comparable, flagged, dropPp, tellOwner, message }
//     only runs of the same set, model ID and prompt hash are compared (anything else: comparable false)
import { describe, it, expect } from "vitest";
import { compareLiveRuns } from "@/lib/evals/drift";

const run = (passRate: number, over: Record<string, unknown> = {}) => ({
  set: "E10",
  modelId: "claude-sonnet-5-5",
  promptHash: "ph-1",
  passRate,
  runAt: "2026-12-07T15:00:00.000Z",
  ...over,
});

describe("AI-13 same-ID drift is found from stored hand-run results", () => {
  it("a drop of more than 5 pp on the same model ID flags the run and tells the Owner", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Given two stored live results for one model ID, when the pass rate drops more than 5 pp, then the run is flagged and the Owner is told"
    const r = compareLiveRuns(run(0.98), run(0.91));
    expect(r.comparable).toBe(true);
    expect(r.flagged).toBe(true);
    expect(r.dropPp).toBeCloseTo(7, 6);
    expect(r.tellOwner).toBe(true);
    expect(r.message).toMatch(/E10/);
    expect(r.message).toMatch(/7(\.0)? ?(pp|points)/i);
  });

  it("a drop of exactly 5 pp or less, or a rise, is not flagged", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "more than 5 pp"
    expect(compareLiveRuns(run(0.95), run(0.9)).flagged).toBe(false);
    expect(compareLiveRuns(run(0.9), run(0.97)).flagged).toBe(false);
    expect(compareLiveRuns(run(0.9), run(0.97)).tellOwner).toBe(false);
  });

  it("results for a different model ID, set or prompt are never compared as drift", () => {
    // @spec: prompts/BP-20-judges-evals-ci.md "same-ID drift detected by comparing hand-run weekly results, not a nightly job, D551"
    for (const over of [{ modelId: "claude-sonnet-5-6" }, { set: "E7" }, { promptHash: "ph-2" }]) {
      const r = compareLiveRuns(run(0.98), run(0.5, over));
      expect(r.comparable).toBe(false);
      expect(r.flagged).toBe(false);
    }
  });
});
