// AI-59: off-the-shelf metrics (ROUGE, BLEU, "helpfulness") are never gates. The gate config
// lists only failure-mode-specific binary checks.
//
// File this test fixes for the builder: tests/evals/gates.json
//   { gates: [{ id, set, check: "binary", failure_mode, threshold }] }
import { describe, it, expect } from "vitest";
import path from "node:path";
import { EVALS_DIR, readJson } from "../support/evals";

const GENERIC = /rouge|bleu|meteor|bertscore|perplexity|helpful|coherence|fluency|overall[_ ]?quality|similarity/i;

describe("AI-59 no generic metric in the gate config", () => {
  it("every gate is a binary check tied to a named failure mode", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Failure-mode-specific binary checks only"
    const gates = readJson<{ gates: { id: string; set: string; check: string; failure_mode: string }[] }>(path.join(EVALS_DIR, "gates.json")).gates;
    expect(gates.length).toBeGreaterThan(0);
    for (const g of gates) {
      expect(g.check, g.id).toBe("binary");
      expect(g.failure_mode, g.id).toBeTruthy();
    }
  });

  it("no gate names an off-the-shelf metric", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Review checklist: no generic metric in gate config"
    const raw = JSON.stringify(readJson(path.join(EVALS_DIR, "gates.json")));
    expect(raw).not.toMatch(GENERIC);
  });

  it("the regression and red-team gates are present", () => {
    // @spec: docs/spec/EVALS.md "Every model or prompt change: E10 + E7"
    const sets = readJson<{ gates: { set: string }[] }>(path.join(EVALS_DIR, "gates.json")).gates.map((g) => g.set);
    expect(sets).toContain("E10");
    expect(sets).toContain("E7");
  });
});
