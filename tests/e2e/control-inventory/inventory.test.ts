import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { inventoryReport, tier1Matcher } from "../../../tooling/checks/control-inventory.mjs";

// BR-2 control inventory (the control-inventory rung, activated at BP-02), scoped to Tier 1 by
// two-tier testing (D197, docs/TESTING_TIERS.md): every Tier 1 control rendered in src carries a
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

describe("tier scoping (D197, fails closed)", () => {
  const registry = {
    tier1Patterns: ["^SETTINGS\\.cost\\."],
    tier2Patterns: ["^(CMP|SETTINGS)\\."],
    controls: [{ id: "HELP.privacy", tier: 1 }, { id: "DECK.flip", tier: 2 }],
  };
  const isTier1 = tier1Matcher(registry);

  it("treats an ordinary screen control on the Tier 2 allow-list as Tier 2", () => {
    expect(isTier1("CMP.toast.close")).toBe(false);
    expect(isTier1("SETTINGS.theme")).toBe(false);
  });

  it("keeps a Tier 1 exception inside a Tier 2 prefix as Tier 1", () => {
    expect(isTier1("SETTINGS.cost.cap")).toBe(true);
  });

  it("treats any control not on the allow-list, such as a new approval prefix, as Tier 1", () => {
    expect(isTier1("DECK.approve")).toBe(true);
    expect(isTier1("REPLY.approve")).toBe(true);
    expect(isTier1("SEND.session.start")).toBe(true);
  });

  it("honours an explicit tier on a single control", () => {
    expect(isTier1("HELP.privacy")).toBe(true);
    expect(isTier1("DECK.flip")).toBe(false);
  });

  it("treats every control as Tier 1 when the registry has no tier lists (or empty ones)", () => {
    expect(tier1Matcher({ controls: [] })("CMP.toast.close")).toBe(true);
    expect(tier1Matcher({ tier1Patterns: [], tier2Patterns: [], controls: [] })("CMP.toast.close")).toBe(true);
  });

  it("flags an untracked Tier 1 control and lets an untracked Tier 2 control through", () => {
    const strict = inventoryReport({ root: ROOT, registry: { controls: [] } });
    expect(strict.untracked.length).toBeGreaterThan(0);
    const loose = inventoryReport({ root: ROOT, registry: { tier2Patterns: ["."], controls: [] } });
    expect(loose.untracked).toEqual([]);
    expect(loose.tier2.length).toBeGreaterThan(0);
  });
});
