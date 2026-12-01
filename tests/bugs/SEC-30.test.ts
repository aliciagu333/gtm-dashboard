// SEC-30: the security angle of CC-07 — a slopsquatted name pre-registered by an
// attacker. Same new-package gate; here the name exists but is not approved.
import { describe, expect, it } from "vitest";
import { classifyAddedPackages } from "../../tooling/checks/new-packages.mjs";

describe("SEC-30 slopsquat dependency", () => {
  it("flags an existing-but-unapproved package the agent tried to add", () => {
    const r = classifyAddedPackages({
      added: { "unused-imports": "1.0.0" },
      approved: [],
      registry: { "unused-imports": { versions: { "1.0.0": "2020-01-01T00:00:00Z" } } },
      now: Date.parse("2026-12-01T00:00:00Z"),
    });
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/approved/i);
  });
});
