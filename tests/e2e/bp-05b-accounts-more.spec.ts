import { test, expect } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, type E2EConfig } from "./_support";

// BP-05b: the two list controls added while building (D372): "Show more accounts" pages a long
// list 200 rows at a time (UI-92), and "Try again" re-reads a list that failed to load.
const cfg = (extra: Record<string, unknown>): E2EConfig => ({ autoSignedIn: true, setup: "complete", stage: "seed", ...extra }) as E2EConfig;
const rows = (page: import("@playwright/test").Page) => page.getByRole("table", { name: /accounts/i }).locator('tbody [data-contract="LIST.row"]');

test("@ctl:LIST.more a long list shows 200 rows, and Show more adds the next 200; no data change", async ({ page }) => {
  // @spec: prompts/BP-05b-accounts-screens.md scope "Be ambitious inside the scope: thousands of rows"
  const clean = await gotoApp(page, "/accounts", cfg({ accounts: "bulk_2000" }));
  await waitForStorage(page);
  await expect(rows(page)).toHaveCount(200);
  await page.getByRole("button", { name: /show more accounts/i }).click(); // @ctl:LIST.more
  await expect(rows(page)).toHaveCount(400);
  expect(Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from accounts"))[0].n)).toBe(2000);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:LIST.retry a list that failed to load comes back with Try again", async ({ page }) => {
  // @spec: prompts/BP-05b-accounts-screens.md scope "Empty, loading and error states for every list"
  const clean = await gotoApp(page, "/accounts", cfg({ accounts: "list", failAccountsRead: true }));
  await waitForStorage(page);
  await expect(page.getByText(/couldn.t load your accounts/i)).toBeVisible();
  await page.getByRole("button", { name: /try again/i }).click(); // @ctl:LIST.retry
  await expect(rows(page)).toHaveCount(3);
  expect(clean.errors.filter((e) => !/accounts read failed \(test\)/i.test(e)), clean.errors.join("\n")).toEqual([]);
});
