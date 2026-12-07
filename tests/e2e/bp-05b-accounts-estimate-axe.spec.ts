import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp, waitForStorage, type E2EConfig } from "./_support";

// BP-05b: axe on the Accounts screen with "Research more accounts" open. Kept apart from
// bp-05b-accounts.spec.ts because Playwright's Firefox build crashes its content process
// ("Page crashed") whenever axe scans this re-rendered page, even scoped to the panel (D376).
// Quarantined (tests/ci-exclusions.json) until that crash is fixed; the list's own axe scan
// still runs on all three engines in bp-05b-accounts.spec.ts.
type Cfg = E2EConfig & { setup?: "complete"; stage?: "seed"; accounts?: "list" };

test("the Accounts screen has no axe violations (estimate open)", async ({ page }) => {
  // @spec: prompts/BP-05b-accounts-screens.md design_checks "axe shows 0 violations"
  await gotoApp(page, "/accounts", { autoSignedIn: true, setup: "complete", stage: "seed", accounts: "list" } as Cfg as E2EConfig);
  await waitForStorage(page);
  await expect(page.getByRole("heading", { name: /^accounts$/i })).toBeVisible();
  await page.getByRole("button", { name: /research more accounts/i }).click();
  await page.getByLabel(/how many accounts/i).fill("5");
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
});
