import { test, expect, type Page } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, type E2EConfig } from "./_support";

// D277 (Alicia, live): finishing setup, reloading or coming back later asked her to sign in again,
// because every page load forgot who was signed in. These start signed out and click the button.
const cfg = { signin: "success", email: "founder@acme.example" } as E2EConfig;
const signInButton = (page: Page) => page.getByRole("button", { name: /continue with google/i });

async function signIn(page: Page, extra: { setupAt?: "legal" } = {}): Promise<void> {
  await gotoApp(page, "/", { ...cfg, ...extra } as E2EConfig);
  await signInButton(page).click();
  await expect(page.locator("h1")).toHaveText(/Today/);
  await waitForStorage(page);
}

async function expectStillIn(page: Page): Promise<void> {
  await waitForStorage(page);
  await expect(page.locator("h1")).toHaveText(/Today/);
  await expect(signInButton(page)).toHaveCount(0);
}

test.describe("sign-in stays (D277)", () => {
  test("finishing setup lands on Today still signed in, and a reload stays there", async ({ page }) => {
    // The last two steps as a founder does them: legal details, then the booking link.
    await signIn(page, { setupAt: "legal" });
    await page.goto("/setup");
    await waitForStorage(page);
    await page.getByLabel(/legal (name|entity)|company name/i).fill("Lane Labs, Inc.");
    await page.getByLabel(/postal address/i).fill("100 Market St, San Francisco, CA 94105");
    await page.getByLabel(/privacy/i).fill("https://docs.getonlane.com/privacy");
    await page.locator("[data-contract='LEGAL.save']").click();
    await page.getByRole("button", { name: /^continue$/i }).click();
    await page.locator("[data-contract='BOOK.link.skip']").click();
    await page.waitForURL((u) => u.pathname === "/");
    await expectStillIn(page);
    await page.reload();
    await expectStillIn(page);
    // Who, never a key to their Google account (GC-G4).
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect(stored).not.toMatch(/ya29|access_token/);
  });

  test("Sign out is remembered too", async ({ page }) => {
    await signIn(page);
    await page.locator("[data-contract='SHELL.signout']").first().click();
    await expect(signInButton(page)).toBeVisible();
    await page.reload();
    await expect(signInButton(page)).toBeVisible();
  });

  test("after a reload Gmail still shows connected, and the test email asks Google and sends", async ({ page }) => {
    const set = { autoSignedIn: true, email: "founder@acme.example", setupAt: "inbox", gmailConnected: true, gmailTokenMissing: true, dns: "pass", testMessage: "signed" } as E2EConfig;
    await gotoApp(page, "/setup", set);
    await waitForStorage(page);
    await page.locator("[data-contract='SETUP.inbox.gmail']").click();
    await expect(page.getByText(/gmail connected: founder@acme\.example/i)).toBeVisible();
    await page.getByRole("button", { name: /^continue$/i }).click();
    await page.locator("[data-contract='HEALTH.testmail']").click();
    await expect(page.getByText(/test sent\. signing checked below/i)).toBeVisible();
    expect(await dbQuery(page, "select 1 from sends")).toHaveLength(0);
  });
});

// Tier 1 (UI-09, GC-A1): approving still needs Google in this page, not just a remembered name.
test("@ctl:AUTH.google after a reload, nothing is approved until Google confirms it is you", async ({ page }) => {
  const set = { ...cfg, seedDeck: { drafts: 2 } } as E2EConfig;
  await gotoApp(page, "/", set);
  await signInButton(page).click();
  await waitForStorage(page);
  await page.reload();
  await expectStillIn(page);
  const approve = page.locator("[data-contract='DECK.approve']").first();
  await approve.click();
  expect(await dbQuery(page, "select 1 from approvals")).toHaveLength(0);
  await page.getByRole("button", { name: /confirm with google/i }).click(); // @ctl:AUTH.google
  await expect(page.getByRole("button", { name: /confirm with google/i })).toHaveCount(0);
  await approve.click();
  await expect(page.getByRole("status").filter({ hasText: /approved/i })).toBeVisible();
  expect(await dbQuery(page, "select 1 from approvals")).toHaveLength(1);
});
