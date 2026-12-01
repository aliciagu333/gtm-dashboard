// CC-08: silent regression — the FULL suite (every earlier bug test), not a
// subset, must run on every change. Prove the verify ladder's full mode runs the
// whole unit/contract/bug surface and never filters to "related" tests.
import { describe, expect, it } from "vitest";
import { ladder } from "../../tooling/verify.mjs";

describe("CC-08 full regression", () => {
  it("full mode includes unit, contracts and bug rungs", () => {
    const rungs = ladder("full").map((r) => r.name);
    expect(rungs).toContain("unit");
    expect(rungs).toContain("contracts");
    expect(rungs).toContain("bugs");
  });

  it("no rung runs a filtered subset of tests", () => {
    for (const r of ladder("full")) {
      expect(JSON.stringify(r.commands ?? [])).not.toMatch(/--changed|related|-t\s/);
    }
  });
});
