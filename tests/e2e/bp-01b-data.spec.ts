import { test, expect } from "@playwright/test";
import { gotoApp, waitForStorage, scanAxe } from "./_support";

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Founder Example" };

test.describe("BP-01b header chip and Where your data lives", () => {
  test("the header shows a backup status chip when signed in", async ({ page }) => {
    const { errors } = await gotoApp(page, "/", signedIn);
    await waitForStorage(page);
    await expect(page.getByTestId("backup-chip")).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test('"Back up now" backs up and reports success', async ({ page }) => {
    await gotoApp(page, "/data", signedIn);
    await page.getByRole("button", { name: "Back up now" }).click();
    await expect(page.getByText(/backed up just now/i)).toBeVisible({ timeout: 15000 });
  });

  test("Where your data lives shows the account and all its buttons", async ({ page }) => {
    await gotoApp(page, "/data", signedIn);
    await expect(page.getByText("founder@example.com")).toBeVisible();
    for (const name of [
      "Back up now",
      "Download a backup file",
      "Restore a version",
      "Delete everything on this device",
      "Disconnect Google",
    ]) {
      await expect(page.getByRole("button", { name })).toBeVisible();
    }
  });

  test("the data page has no accessibility violations and reflows at 320px", async ({ page, browserName }) => {
    await gotoApp(page, "/data", signedIn);
    // D251: the data page loads lazily inside the app shell; scan once it is on screen, not before.
    await expect(page.getByRole("button", { name: "Back up now" })).toBeVisible({ timeout: 15000 });
    const results = await scanAxe(page, browserName);
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);

    await page.setViewportSize({ width: 320, height: 800 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
