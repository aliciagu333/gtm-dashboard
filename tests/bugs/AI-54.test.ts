// AI-54: no live model in unit or e2e tests; live evals report pass^k over k runs instead of
// retrying until green.
//
// Module API this test fixes for the builder:
//   @/lib/evals/live  passHatK(runs: boolean[][]) -> share of cases whose k runs all passed;
//                     formatLiveReport({ set, k, runs }) -> text that names "pass^k" and its value
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/evals";
import { passHatK, formatLiveReport } from "@/lib/evals/live";

const KEY = ["ANTHROPIC", "API", "KEY"].join("_");

describe("AI-54 nondeterminism is measured, never retried away", () => {
  it("no test runner config or CI workflow reads an Anthropic API key", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Grep: no `ANTHROPIC_API_KEY` usage in the Vitest or Playwright env"
    const files = ["vitest.config.ts", "vitest.config.mts", "playwright.config.ts", ".github/workflows/ci.yml", "tooling/verify.mjs"]
      .map((f) => path.join(ROOT, f))
      .filter(existsSync);
    expect(files.length).toBeGreaterThanOrEqual(3);
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toContain(KEY);
  });

  it("the live eval reports pass^k: a case counts only if all k runs passed", () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Live eval reports pass^k"
    expect(passHatK([[true, true, true], [true, false, true], [true, true, true], [false, false, false]])).toBeCloseTo(0.5, 6);
    expect(() => passHatK([])).toThrow();
    const report = formatLiveReport({ set: "E3", k: 3, runs: [[true, true, true], [true, false, true]] });
    expect(report).toMatch(/pass\^3/);
    expect(report).toMatch(/50(\.0)?%/);
  });
});
