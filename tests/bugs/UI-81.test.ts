import path from "node:path";
import { describe, expect, it } from "vitest";
import { scanBrittleLocators } from "../../tooling/checks/ui-guards.mjs";
import { walk, read } from "../../tooling/checks/_util.mjs";
import { ROOT } from "../support/helpers";

// UI-81: no brittle locators or sleeps in e2e — getByRole, web-first assertions, no
// waitForTimeout and no CSS-class locators.
describe("UI-81 robust e2e locators", () => {
  it("flags waitForTimeout and a CSS-class locator", () => {
    expect(scanBrittleLocators("await page.waitForTimeout(500)").ok).toBe(false);
    expect(scanBrittleLocators("page.locator('.cell')").ok).toBe(false);
  });

  it("the real e2e specs use no brittle locators", () => {
    const violations: string[] = [];
    for (const f of walk([path.join(ROOT, "tests", "e2e")], { exts: [".spec.ts"] })) {
      violations.push(...scanBrittleLocators(read(f)).violations.map((v: string) => `${f}: ${v}`));
    }
    expect(violations, violations.join("\n")).toEqual([]);
  });
});
