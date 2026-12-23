import { test, expect } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, type E2EConfig } from "./_support";

// D269 (setup review): connecting Gmail and sending the test email work inside setup, without a
// trip to Settings that loses the founder's place; the tracker's links open something real.
const base = { autoSignedIn: true, email: "founder@acme.example" };

test.describe("Setup: Gmail inside setup (D269)", () => {
  test("@ctl:GMAIL.connect @ctl:HEALTH.testmail connects Gmail on the inbox step, then sends the test from step 9", async ({ page }) => {
    const clean = await gotoApp(page, "/setup", { ...base, setupAt: "inbox", dns: "pass", testMessage: "signed" } as E2EConfig);
    await waitForStorage(page);
    await page.locator("[data-contract='SETUP.inbox.gmail']").click();
    await page.locator("[data-contract='GMAIL.connect']").click(); // @ctl:GMAIL.connect
    await expect(page.getByText(/gmail connected: founder@acme\.example/i)).toBeVisible();
    await expect(page).toHaveURL(/step=inbox/);
    expect(await dbQuery(page, "select 1 from mailboxes")).toHaveLength(1);
    await page.getByRole("button", { name: /^continue$/i }).click();
    await page.locator("[data-contract='HEALTH.testmail']").click(); // @ctl:HEALTH.testmail
    await expect(page.getByText(/test sent\. signing checked below/i)).toBeVisible();
    const audit = await dbQuery<{ action: string }>(page, "select action from audit_log");
    expect(audit.map((r) => r.action)).toEqual(expect.arrayContaining(["gmail.connect", "health.testmail"]));
    expect(await dbQuery(page, "select 1 from sends")).toHaveLength(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:GMAIL.connect after a page load, a second Google account is refused", async ({ page }) => {
    await gotoApp(page, "/setup", { ...base, setupAt: "inbox", gmailConnected: true, gmailTokenMissing: true } as E2EConfig);
    await waitForStorage(page);
    await page.locator("[data-contract='SETUP.inbox.gmail']").click();
    await page.evaluate(() => {
      (window as unknown as { __GTM_E2E__: { email: string } }).__GTM_E2E__.email = "other@acme.example";
    });
    await page.locator("[data-contract='GMAIL.connect']").click(); // @ctl:GMAIL.connect
    await expect(page.locator(".field-error").filter({ hasText: /account/i })).toBeVisible();
    await expect(page.getByText(/gmail connected:/i)).toHaveCount(0);
    expect(await dbQuery(page, "select 1 from mailboxes")).toHaveLength(1);
  });

  test("the tracker's writing voice link opens its Settings panel", async ({ page }) => {
    const clean = await gotoApp(page, "/setup", { ...base, setupAt: "inbox" } as E2EConfig);
    await waitForStorage(page);
    await page.locator("[data-contract='TRACKER.item'][data-key='voice']").click();
    await waitForStorage(page);
    await expect(page.locator("#voice-title")).toBeInViewport();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("a radio button sits beside its label, not above it", async ({ page }) => {
    await gotoApp(page, "/setup", { ...base, setupAt: "first_value", firstValue: "three" } as E2EConfig);
    await waitForStorage(page);
    await page.goto("/setup?step=stage");
    await waitForStorage(page);
    const radio = await page.getByRole("radio", { name: /no customers yet/i }).boundingBox();
    const label = await page.getByText("No customers yet", { exact: true }).boundingBox();
    expect(radio && label && Math.abs(radio.y + radio.height / 2 - (label.y + label.height / 2))).toBeLessThan(8);
  });
});

test.describe("Setup: no dead ends, and new founders start in it (D269)", () => {
  test("Skip for now at Step 0 goes on to Time and pace; research stays locked", async ({ page }) => {
    const clean = await gotoApp(page, "/setup", { ...base, setup: "stage_done", stage: "seed" } as E2EConfig);
    await waitForStorage(page);
    await page.getByRole("button", { name: /^skip for now$/i }).click();
    await expect(page.getByRole("heading", { name: /time and pace/i })).toBeVisible();
    expect(await dbQuery(page, "select 1 from step0_inputs where completed_at is not null")).toHaveLength(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("signing in to a brand-new workspace opens setup", async ({ page }) => {
    await gotoApp(page, "/", { signin: "success", email: "founder@acme.example", openSetupOnSignIn: true } as E2EConfig);
    await page.getByRole("button", { name: /continue with google/i }).click();
    await page.waitForURL(/\/setup/);
    await waitForStorage(page);
    await expect(page.getByRole("heading", { name: /how we use your data/i })).toBeVisible();
    // The redirect must not decide who the send gate treats as the founder.
    expect(await dbQuery(page, "select 1 from settings_local where name = 'founder_email'")).toHaveLength(0);
  });
});
