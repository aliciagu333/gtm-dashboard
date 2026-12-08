// AI-58: one-sided test sets. Every eval set holds "should" and "should not" cases, and at
// least 30% are negatives, counted in CI from the registry and the case files.
import { describe, it, expect } from "vitest";
import path from "node:path";
import { EVALS_DIR, readJson } from "../support/evals";
import { loadSet } from "@/lib/evals/sets";

type RegistrySet = { set: string; should: number; should_not: number };
const sets = () => readJson<{ sets: RegistrySet[] }>(path.join(EVALS_DIR, "registry.json")).sets;

describe("AI-58 both directions in every set", () => {
  it("every set has at least 30% negative cases, counted from its cases", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Golden set has ≥30% negative cases (counted in CI)"
    expect(sets().length).toBeGreaterThan(0);
    for (const s of sets()) {
      const cases = loadSet(s.set).cases;
      const neg = cases.filter((c) => c.expect === "fail").length;
      const pos = cases.length - neg;
      expect(pos, `${s.set} should-cases`).toBeGreaterThan(0);
      expect(neg / cases.length, `${s.set} negatives`).toBeGreaterThanOrEqual(0.3);
      expect({ should: pos, should_not: neg }, `${s.set} registry counts`).toEqual({ should: s.should, should_not: s.should_not });
    }
  });

  it("the researcher set includes insufficient-evidence, injected-page and wrong-entity negatives", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "The golden set includes negatives: no-evidence companies, injected pages, wrong-entity pages"
    const tags = new Set(loadSet("E4").cases.filter((c) => c.expect === "fail").flatMap((c) => (c as { tags?: string[] }).tags ?? []));
    for (const t of ["no_evidence", "injected_page", "wrong_entity"]) expect(tags.has(t), t).toBe(true);
  });
});
