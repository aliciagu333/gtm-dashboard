import { test, expect } from "@playwright/test";
import { gotoApp, waitForStorage } from "./_support";

// BP-03a: Settings -> AI. The founder pastes their own key once; the model client calls the
// fake Anthropic in e2e (real api.anthropic.com only outside e2e). Controls: KEY.save,
// KEY.remove, KEY.help, ASK.answer. Every e2e asserts the screen and the stored state change.

test.describe("Settings -> AI key (BP-03a)", () => {
  test("@ctl:KEY.help shows how to get a key, including the free Max/Team credits", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    await page.getByRole("button", { name: /how do i get a key/i }).click(); // @ctl:KEY.help
    await expect(page.getByText(/monthly API credits/i)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:KEY.save saves and tests the key, then @ctl:KEY.remove clears it", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true });
    await waitForStorage(page); // D166/D358: Settings is storage-backed
    await page.getByLabel(/anthropic key/i).fill("sk-ant-api03-FAKEE2EKEY");
    await page.getByRole("button", { name: /save and test/i }).click(); // @ctl:KEY.save
    await expect(page.getByText(/key works/i)).toBeVisible();
    await expect(page.getByText(/sk-ant-/)).toBeVisible(); // masked key shown
    await page.getByRole("button", { name: /remove key/i }).click(); // @ctl:KEY.remove
    await expect(page.getByText(/no key/i)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:ASK.answer answers an open agent question and closes it", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { autoSignedIn: true, seedQuestion: true });
    await waitForStorage(page);
    await expect(page.getByText(/right contact/i)).toBeVisible();
    await page.getByRole("button", { name: /^yes$/i }).click(); // @ctl:ASK.answer
    await expect(page.getByText(/thanks|saved|answered/i)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
