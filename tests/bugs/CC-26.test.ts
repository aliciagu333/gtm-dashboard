// CC-26: committed .only/.skip/.todo must be rejected.
import { describe, expect, it } from "vitest";
import { scanFocusedTests } from "../../tooling/checks/focused-tests.mjs";
import { fixture } from "../support/helpers";

describe("CC-26 focused/skipped-test ban", () => {
  it("flags describe.only, it.only, it.skip and test.todo", () => {
    const r = scanFocusedTests([fixture("focused-test.ts")]);
    expect(r.ok).toBe(false);
    const text = r.violations.join("\n");
    expect(text).toMatch(/\.only/);
    expect(text).toMatch(/\.skip/);
  });

  it("passes a clean test file", () => {
    const r = scanFocusedTests([fixture("..", "..", "tests", "unit", "clock.test.ts")]);
    expect(r.ok).toBe(true);
  });
});
