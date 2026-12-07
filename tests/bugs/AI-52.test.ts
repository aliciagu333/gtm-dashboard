// AI-52: judge drift after a model or prompt change. The judge's model ID is pinned on its own,
// and any change to a judge's config (model or prompt) needs the calibration job to pass.
//
// Module API this test fixes for the builder:
//   @/lib/evals/gate
//     judgeConfigGate({ changed: { judge, newHash }[], calibrations: { judge, hash, passed }[] }) -> { ok, missing: string[] }
//   @/lib/evals/judges  JUDGE_MODELS: Record<judge, modelId>  (pinned separately from the agents' models)
import { describe, it, expect } from "vitest";
import { judgeConfigGate } from "@/lib/evals/gate";
import { JUDGES, JUDGE_MODELS } from "@/lib/evals/judges";
import { specForId } from "@/lib/ai/registry";

describe("AI-52 a judge change needs the calibration job", () => {
  it("a changed judge config without a passing calibration for the new hash fails CI", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "CI: a change to the judge config requires the calibration job to pass"
    const changed = [{ judge: "voice", newHash: "jv-2" }];
    expect(judgeConfigGate({ changed, calibrations: [] })).toEqual({ ok: false, missing: ["voice"] });
    expect(judgeConfigGate({ changed, calibrations: [{ judge: "voice", hash: "jv-1", passed: true }] }).ok).toBe(false);
    expect(judgeConfigGate({ changed, calibrations: [{ judge: "voice", hash: "jv-2", passed: false }] }).ok).toBe(false);
    expect(judgeConfigGate({ changed, calibrations: [{ judge: "voice", hash: "jv-2", passed: true }] })).toEqual({ ok: true, missing: [] });
    expect(judgeConfigGate({ changed: [], calibrations: [] })).toEqual({ ok: true, missing: [] });
  });

  it("each judge has its own pinned model ID, taken from the model registry", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "The judge model ID is pinned separately"
    for (const j of JUDGES) {
      expect(JUDGE_MODELS[j], j).toBeTruthy();
      expect(specForId(JUDGE_MODELS[j]), `${j} model in the registry`).toBeDefined();
    }
  });
});
