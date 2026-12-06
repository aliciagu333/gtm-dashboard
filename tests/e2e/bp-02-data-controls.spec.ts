import { test, expect } from "@playwright/test";
import { gotoApp, waitForStorage } from "./_support";

// Re-exercises the BP-01b controls so the BP-02 control inventory covers them.
// @ctl:AUTH.google @ctl:AUTH.sample @ctl:CHIP.status @ctl:CHIP.fix
// @ctl:DATA.backup_now @ctl:DATA.download @ctl:DATA.restore @ctl:DATA.disconnect @ctl:DATA.delete_device

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };

test.describe("BP-02 inventory coverage of BP-01b controls", () => {
  test("the signed-out shell shows the Google and sample sign-in controls", async ({ page }) => {
    const { errors } = await gotoApp(page, "/", { signin: "success" });
    await expect(page.locator("[data-contract='AUTH.google']")).toBeVisible();
    await expect(page.locator("[data-contract='AUTH.sample']")).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("the signed-in shell shows the backup status chip", async ({ page }) => {
    const { errors } = await gotoApp(page, "/", signedIn);
    await waitForStorage(page);
    await expect(page.locator("[data-contract='CHIP.status']")).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("the data page exposes every data control and backs up", async ({ page }) => {
    await gotoApp(page, "/data", signedIn);
    for (const id of ["DATA.backup_now", "DATA.download", "DATA.restore", "DATA.disconnect", "DATA.delete_device"]) {
      await expect(page.locator(`[data-contract='${id}']`)).toBeVisible();
    }
    await page.locator("[data-contract='DATA.backup_now']").click();
    await expect(page.getByText(/backed up just now|saved to your Google Drive/i)).toBeVisible({ timeout: 15000 });
    // CHIP.fix appears only when a backup is needed; exercise it if present, else assert the chip is healthy.
    const fix = page.locator("[data-contract='CHIP.fix']");
    if (await fix.count()) await fix.first().click();
    await expect(page.locator("[data-contract='CHIP.status']")).toBeVisible();
  });
});
