// CC-09: a registry symbol defined twice (context loss / duplicate impl) must be
// rejected.
import { describe, expect, it } from "vitest";
import { scanDupExports } from "../../tooling/checks/dup-exports.mjs";
import { fixture } from "../support/helpers";

describe("CC-09 duplicate-export ban", () => {
  it("flags the same exported symbol defined in two files", () => {
    const r = scanDupExports([
      fixture("dup-export-a.ts"),
      fixture("dup-export-b.ts"),
    ]);
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/isSuppressed/);
  });

  it("passes when each symbol is defined once", () => {
    const r = scanDupExports([fixture("dup-export-a.ts")]);
    expect(r.ok).toBe(true);
  });
});
