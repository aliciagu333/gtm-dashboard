// CC-05: tests that pass trivially (expect(true), no assertion) must be rejected.
import { describe, expect, it } from "vitest";
import { scanTrivialTests } from "../../tooling/checks/trivial-tests.mjs";
import { fixture } from "../support/helpers";

describe("CC-05 trivial-test ban", () => {
  it("flags a bare truthy assertion and a test with no assertion", () => {
    const r = scanTrivialTests([fixture("trivial-test.ts")]);
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/trivial-test\.ts/);
  });

  it("passes a real assertion", () => {
    const r = scanTrivialTests([fixture("..", "..", "tests", "unit", "env.test.ts")]);
    expect(r.ok).toBe(true);
  });
});
