// CC-21: dead code / unused exports (two sendEmail functions, the tested one
// unused) must be caught.
import { describe, expect, it } from "vitest";
import path from "node:path";
import { scanUnusedExports } from "../../tooling/checks/unused-exports.mjs";
import { fixture, ROOT } from "../support/helpers";

describe("CC-21 unused-export ban", () => {
  it("flags an exported symbol that nothing imports", () => {
    const r = scanUnusedExports({ targets: [fixture("unused-export.ts")], importers: [] });
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/sendEmailUnusedDuplicate/);
  });

  it("passes src/ exports that are used by src or tests", () => {
    const r = scanUnusedExports({
      targets: [path.join(ROOT, "src", "lib", "clock.ts")],
      importersDir: ROOT,
    });
    expect(r.ok, r.violations.join("\n")).toBe(true);
  });
});
