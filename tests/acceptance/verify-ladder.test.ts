import { describe, expect, it } from "vitest";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { activeRungs, checkInactiveRungs } from "../../tooling/verify.mjs";
import { evaluateConsole } from "../../tooling/checks/e2e-gate.mjs";
import { checkBugTests } from "../../tooling/checks/bug-presence.mjs";
import { ROOT } from "../support/helpers";

describe("BR-4 verification ladder", () => {
  // @spec: prompts/BP-00a-build-rails.md "Given an activated rung that reports \"not applicable\" or runs 0 tests"
  it("fails when an activated rung ran 0 tests after its activating prompt", () => {
    // 'bugs' is activated by BP-00a; simulate it running 0 tests.
    const passingBps = ["BP-00a"];
    const results = activeRungs(passingBps).map((r) => ({
      name: r.name,
      applicable: true,
      testsRun: r.name === "bugs" ? 0 : 1,
    }));
    const inactive = checkInactiveRungs(results, passingBps);
    expect(inactive).toContain("bugs");
  });

  // @spec: prompts/BP-00a-build-rails.md "Given an e2e test that logs a console error or hydration warning on the production build"
  it("fails an e2e test that logs a console error or hydration warning", () => {
    const v = evaluateConsole([
      { type: "console", level: "error", text: "boom" },
      { type: "console", level: "warning", text: "Warning: hydration mismatch" },
    ]);
    expect(v.length).toBeGreaterThan(0);
    expect(evaluateConsole([{ type: "console", level: "info", text: "ok" }])).toEqual([]);
  });

  // @spec: prompts/BP-00a-build-rails.md "When a bug-register row homed there has no test file Then `verify:full` fails"
  it("fails when a passing prompt has a bug row with no test file", () => {
    expect(checkBugTests({ root: ROOT, bps: ["BP-00a"] }).ok).toBe(true);
    // D134 used BP-33's unbuilt rows; once BP-33 is built (D666) the gap is simulated: the same
    // register and checker in a copy of the repo with no tests folder, so every home row lacks its test.
    const bare = mkdtempSync(path.join(tmpdir(), "bug-rows-"));
    try {
      for (const d of ["scripts", "docs"]) cpSync(path.join(ROOT, d), path.join(bare, d), { recursive: true });
      expect(checkBugTests({ root: bare, bps: ["BP-33"] }).ok).toBe(false);
    } finally {
      rmSync(bare, { recursive: true, force: true });
    }
  });
});
