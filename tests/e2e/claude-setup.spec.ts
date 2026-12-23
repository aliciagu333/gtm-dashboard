import { test, expect } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery, scanAxe, withoutAxeFontFetch } from "./_support";

// D264: connecting Claude is a guided setup step, so a founder never needs Settings for it.
const cfg = { autoSignedIn: true, noticeAcked: true, claudeStep: true } as Parameters<typeof gotoApp>[2];

test.describe("Setup: Connect Claude", () => {
  test("@ctl:KEY.save the guide is in setup; saving a working key moves on to Your company", async ({ page, browserName }) => {
    const clean = await gotoApp(page, "/setup", cfg);
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: "Connect Claude" })).toBeVisible();
    await expect(page.getByText(/monthly API credits/i)).toBeVisible();
    await expect(page.getByRole("link", { name: /claim credits/i })).toHaveAttribute("href", "https://claude.ai/settings/billing");
    await expect(page.getByRole("link", { name: /get a key/i })).toHaveAttribute("href", "https://platform.claude.com/keys/api-keys");
    await page.getByText("Need help?").click();
    await expect(page.getByText(/don.t include API credits/i)).toBeVisible();
    expect((await scanAxe(page, browserName)).violations).toEqual([]);
    await page.getByLabel(/paste your key/i).fill("sk-ant-api03-FAKEE2EKEY");
    await page.getByRole("button", { name: /save and test/i }).click(); // @ctl:KEY.save
    await expect(page.getByRole("heading", { name: "Your company" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect Claude" })).toHaveCount(0);
    const audit = await dbQuery<{ action: string }>(page, "select action from audit_log order by ws, seq");
    expect(audit.map((r) => r.action)).toContain("ai.key.save");
    expect(withoutAxeFontFetch(clean.errors)).toEqual([]);
  });

  test("@ctl:KEY.paste one press takes the copied key, tests it and moves on", async ({ page }) => {
    const clean = await gotoApp(page, "/setup", cfg);
    await waitForStorage(page);
    // Each browser asks for clipboard access in its own way, so the copied text is stubbed.
    const copied = (text: string | null) =>
      page.evaluate((t) => {
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: { readText: () => (t === null ? Promise.reject(new Error("denied")) : Promise.resolve(t)) },
        });
      }, text);
    const paste = page.getByRole("button", { name: "Paste key" });
    await copied(null);
    await paste.click(); // refused by the browser: the field takes over
    await expect(page.getByLabel(/paste your key/i)).toBeFocused();
    await copied("my shopping list");
    await paste.click();
    await expect(page.getByText(/copy the key first/i)).toBeVisible();
    await expect(page.getByLabel(/paste your key/i)).toHaveValue("");
    await copied("sk-ant-api03-FAKEE2EKEY");
    await paste.click(); // @ctl:KEY.paste
    await expect(page.getByRole("heading", { name: "Your company" })).toBeVisible();
    const audit = await dbQuery<{ action: string }>(page, "select action from audit_log order by ws, seq");
    expect(audit.filter((r) => r.action === "ai.key.save")).toHaveLength(1);
    expect(clean.errors).toEqual([]);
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
