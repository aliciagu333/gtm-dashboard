// CC-07: a hallucinated/slopsquatted dependency (nonexistent, too new, or not on
// the approved list) must fail the new-package check.
import { describe, expect, it } from "vitest";
import { classifyAddedPackages } from "../../tooling/checks/new-packages.mjs";

const now = Date.parse("2026-12-01T00:00:00Z");
const approved = ["left-pad"];
const registry: Record<string, { versions: Record<string, string> } | null> = {
  "left-pad": { versions: { "1.3.0": "2020-01-01T00:00:00Z" } },
  "react-copy-clipboard-ts": null, // does not exist on the registry
  "fresh-pkg": { versions: { "1.0.0": "2026-11-29T00:00:00Z" } }, // 2 days old
};

describe("CC-07 hallucinated / slopsquatted dependency", () => {
  it("flags a nonexistent package", () => {
    const r = classifyAddedPackages({
      added: { "react-copy-clipboard-ts": "1.0.0" },
      approved,
      registry,
      now,
    });
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/does not exist/i);
  });

  it("flags a package under 14 days old", () => {
    const r = classifyAddedPackages({
      added: { "fresh-pkg": "1.0.0" },
      approved: [...approved, "fresh-pkg"],
      registry,
      now,
    });
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/14 days/);
  });

  it("flags a package not on the approved list", () => {
    const r = classifyAddedPackages({
      added: { "left-pad": "1.3.0" },
      approved: [],
      registry,
      now,
    });
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/approved/i);
  });

  it("passes an approved, existing, old-enough package", () => {
    const r = classifyAddedPackages({
      added: { "left-pad": "1.3.0" },
      approved,
      registry,
      now,
    });
    expect(r.ok, r.violations.join("\n")).toBe(true);
  });
});
