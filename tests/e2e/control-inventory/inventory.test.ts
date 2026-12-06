import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { fileURLToPath } from "node:url";
import { inventoryReport } from "../../../tooling/checks/control-inventory.mjs";

// BR-2 control inventory (the control-inventory rung, activated at BP-02): every control
// rendered in src carries a data-contract that is in the registry, and every registry
// control id is exercised by a test tagged @ctl:<id>. 0 untested, 0 untracked controls.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

describe("control inventory (rail BR-2)", () => {
  const registry = JSON.parse(readFileSync(path.join(ROOT, "tests", "contracts", "registry.json"), "utf8"));
  const report = inventoryReport({ root: ROOT, registry });

  it("has no control in the source that is missing from the registry (untracked)", () => {
    expect(report.untracked, `untracked: ${report.untracked.join(", ")}`).toEqual([]);
  });

  it("has no registry control without an exercising @ctl test (uncovered)", () => {
    expect(report.uncovered, `uncovered: ${report.uncovered.join(", ")}`).toEqual([]);
  });

  it("has no registry control that is never rendered in the source (missing)", () => {
    expect(report.missingInSource, `missing: ${report.missingInSource.join(", ")}`).toEqual([]);
  });
});
