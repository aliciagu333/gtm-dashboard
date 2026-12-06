import { test, expect } from "@playwright/test";
import { gotoApp } from "./_support";

// BP-03d: Settings -> Cost. The daily cost limit, the cost meter with "View as table", and the
// test-only bulk-run estimate (Start / Cancel) — the real Start button arrives in BP-05b.
// Controls: SETTINGS.cost.cap, SETTINGS.cost.table, BULK.estimate.confirm, BULK.estimate.cancel.

test.describe("Settings -> Cost (BP-03d)", () => {
  test("@ctl:SETTINGS.cost.cap saves a new daily limit and confirms it", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true });
    await page.getByLabel(/daily cost limit/i).fill("5");
    await page.getByRole("button", { name: /save limit/i }).click(); // @ctl:SETTINGS.cost.cap
    await expect(page.getByText(/saved/i)).toBeVisible();
    await expect(page.getByText(/\$5/)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETTINGS.cost.table switches the cost meter to a table of the same values", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true });
    await page.getByRole("button", { name: /view as table/i }).click(); // @ctl:SETTINGS.cost.table
    await expect(page.getByRole("table", { name: /cost per day/i })).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:BULK.estimate.confirm starts a bulk run from its estimate", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, seedBulk: true });
    await expect(page.getByText(/estimated cost/i)).toBeVisible();
    await page.getByRole("button", { name: /^start$/i }).click(); // @ctl:BULK.estimate.confirm
    await expect(page.getByText(/started|running/i)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:BULK.estimate.cancel closes the estimate without starting", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, seedBulk: true });
    await expect(page.getByText(/estimated cost/i)).toBeVisible();
    await page.getByRole("button", { name: /^cancel$/i }).click(); // @ctl:BULK.estimate.cancel
    await expect(page.getByText(/estimated cost/i)).toBeHidden();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
