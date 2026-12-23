import { test, expect } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery, scanAxe, withoutAxeFontFetch } from "./_support";

// D264: connecting Claude is a guided setup step, so a founder never needs Settings for it.
const cfg = { autoSignedIn: true, noticeAcked: true, claudeStep: true } as Parameters<typeof gotoApp>[2];

test.describe("Setup: Connect Claude", () => {
  test("@ctl:KEY.save the guide is in setup; saving a working key moves on to Your company", async ({ page, browserName }) => {
    const clean = await gotoApp(page, "/setup", cfg);
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: "Connect Claude" })).toBeVisible();
    await expect(page.getByText(/free API credits every month/i)).toBeVisible();
    await page.getByRole("radio", { name: /Pro or Free/i }).check();
    await expect(page.getByText(/don.t include API credits/i)).toBeVisible();
    await page.getByRole("radio", { name: /Max, Ultra or Team/i }).check();
    expect((await scanAxe(page, browserName)).violations).toEqual([]);
    await page.getByLabel(/paste your key/i).fill("sk-ant-api03-FAKEE2EKEY");
    await page.getByRole("button", { name: /save and test/i }).click(); // @ctl:KEY.save
    await expect(page.getByRole("heading", { name: "Your company" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect Claude" })).toHaveCount(0);
    const audit = await dbQuery<{ action: string }>(page, "select action from audit_log order by ws, seq");
    expect(audit.map((r) => r.action)).toContain("ai.key.save");
    expect(withoutAxeFontFetch(clean.errors)).toEqual([]);
  });

  test("skipping goes on, and Your company offers the way back", async ({ page }) => {
    const clean = await gotoApp(page, "/setup", cfg);
    await waitForStorage(page);
    await page.getByRole("button", { name: /skip for now/i }).click();
    await expect(page.getByRole("heading", { name: "Your company" })).toBeVisible();
    await page.getByRole("button", { name: "Connect Claude" }).click();
    await expect(page.getByRole("heading", { name: "Connect Claude" })).toBeVisible();
    expect(clean.errors).toEqual([]);
  });
});
