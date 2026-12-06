import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { scanControls, uncoveredContracts } from "../../tooling/checks/control-inventory.mjs";
import { ROOT } from "../support/helpers";

// CC-11: unwired UI — every rendered control carries a data-contract, is in the
// registry, and has an exercising test. The registry is populated at BP-02.
describe("CC-11 interaction inventory", () => {
  it("flags a button with no data-contract", () => {
    expect(scanControls({ html: "<button>Go</button>" }).ok).toBe(false);
  });

  it("flags a registry control with no exercising test", () => {
    const r = uncoveredContracts({ registry: { controls: [{ id: "a" }, { id: "b" }] }, exercised: ["a"] });
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toContain("b");
  });

  it("the BP-02 registry is populated with controls", () => {
    const reg = JSON.parse(readFileSync(path.join(ROOT, "tests", "contracts", "registry.json"), "utf8"));
    expect(Array.isArray(reg.controls)).toBe(true);
    expect(reg.controls.length).toBeGreaterThan(0);
    expect(reg.controls.some((c: { id: string }) => c.id === "SHELL.rail.today")).toBe(true);
  });
});
