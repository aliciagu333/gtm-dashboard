import { describe, expect, it } from "vitest";
import { uncoveredContracts } from "../../tooling/checks/control-inventory.mjs";

// UI-83: no untested controls may merge. The inventory reports 0 uncovered when every
// registry id is exercised.
describe("UI-83 interactive-surface coverage", () => {
  it("reports 0 uncovered when every control is exercised", () => {
    const reg = { controls: [{ id: "x" }, { id: "y" }] };
    expect(uncoveredContracts({ registry: reg, exercised: ["x", "y"] }).ok).toBe(true);
  });
  it("names the untested control otherwise", () => {
    const reg = { controls: [{ id: "x" }, { id: "y" }] };
    const r = uncoveredContracts({ registry: reg, exercised: ["x"] });
    expect(r.ok).toBe(false);
    expect(r.violations.join(" ")).toContain("y");
  });
});
