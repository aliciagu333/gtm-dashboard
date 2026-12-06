import path from "node:path";
import { describe, expect, it } from "vitest";
import { scanNext16 } from "../../tooling/checks/ui-guards.mjs";
import { walk, read } from "../../tooling/checks/_util.mjs";
import { ROOT } from "../support/helpers";

// UI-31: no pre-Next-16 sync params/cookies(). (The build running green in CI is the
// other half of the proof.)
describe("UI-31 Next 16 async dynamic APIs", () => {
  it("flags sync cookies() and direct params access", () => {
    expect(scanNext16("const c = cookies()").ok).toBe(false);
    expect(scanNext16("function P({ params }) { return params.id }").ok).toBe(false);
  });

  it("the real app source has no pre-Next-16 sync dynamic API", () => {
    const violations: string[] = [];
    for (const f of walk([path.join(ROOT, "src", "app")], { exts: [".ts", ".tsx"] })) {
      violations.push(...scanNext16(read(f)).violations.map((v: string) => `${f}: ${v}`));
    }
    expect(violations, violations.join("\n")).toEqual([]);
  });
});
