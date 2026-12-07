import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { inventoryReport, tier1Matcher } from "../../../tooling/checks/control-inventory.mjs";

// BR-2 control inventory (the control-inventory rung, activated at BP-02), scoped to Tier 1 by
// two-tier testing (D189, docs/TESTING_TIERS.md): every Tier 1 control rendered in src carries a
// data-contract that is in the registry, and every Tier 1 registry id is exercised by a test
// tagged @ctl:<id> — 0 untested, 0 untracked Tier 1 controls. Tier 2 controls need neither; the
// founder-journey e2e covers them. Every registry id, either tier, must still be rendered.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

describe("control inventory (rail BR-2, Tier 1 scope)", () => {
  const registry = JSON.parse(readFileSync(path.join(ROOT, "tests", "contracts", "registry.json"), "utf8"));
  const report = inventoryReport({ root: ROOT, registry });

  it("has no Tier 1 control in the source that is missing from the registry (untracked)", () => {
    expect(report.untracked, `untracked: ${report.untracked.join(", ")}`).toEqual([]);
  });

  it("has no Tier 1 registry control without an exercising @ctl test (uncovered)", () => {
    expect(report.uncovered, `uncovered: ${report.uncovered.join(", ")}`).toEqual([]);
  });

  it("has no registry control that is never rendered in the source (missing)", () => {
    expect(report.missingInSource, `missing: ${report.missingInSource.join(", ")}`).toEqual([]);
  });
});

describe("tier scoping (D189)", () => {
  const registry = {
    tier1Patterns: ["^(SEND|KEY)\\.", "^SETTINGS\\.cost\\."],
    controls: [
      { id: "SEND.session.start" },
      { id: "CMP.toast.close" },
      { id: "SETTINGS.cost.cap" },
      { id: "HELP.privacy", tier: 1 },
    ],
  };

  it("treats a sending, key or cost control as Tier 1 and an ordinary screen control as Tier 2", () => {
    const isTier1 = tier1Matcher(registry);
    expect(isTier1("SEND.session.start")).toBe(true);
    expect(isTier1("KEY.save")).toBe(true);
    expect(isTier1("SETTINGS.cost.cap")).toBe(true);
    expect(isTier1("SETTINGS.theme")).toBe(false);
    expect(isTier1("CMP.toast.close")).toBe(false);
  });

  it("treats a control marked \"tier\": 1 as Tier 1 even when no pattern matches it", () => {
    expect(tier1Matcher(registry)("HELP.privacy")).toBe(true);
  });

  it("falls back to Tier 1 for every control when the registry names no patterns (fail safe)", () => {
    expect(tier1Matcher({ controls: [{ id: "CMP.toast.close" }] })("CMP.toast.close")).toBe(true);
  });

  it("requires no test and no registry row for a Tier 2 control rendered in the source", () => {
    const report = inventoryReport({
      root: ROOT,
      registry: { tier1Patterns: ["^NOTHINGMATCHES\\."], controls: [] },
    });
    expect(report.untracked).toEqual([]);
    expect(report.uncovered).toEqual([]);
    expect(report.tier2.length).toBeGreaterThan(0);
  });
});
