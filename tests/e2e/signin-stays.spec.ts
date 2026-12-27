import { test, expect, type Page } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, type E2EConfig } from "./_support";

// D271 (Alicia, live): finishing setup, reloading or coming back later asked her to sign in again,
// because every page load forgot who was signed in. These start signed out and click the button.
const cfg = { signin: "success", email: "founder@acme.example" } as E2EConfig;
const signInButton = (page: Page) => page.getByRole("button", { name: /continue with google/i });

async function signIn(page: Page): Promise<void> {
  await gotoApp(page, "/", cfg);
  await signInButton(page).click();
  await expect(page.locator("h1")).toHaveText(/Today/);
  await waitForStorage(page);
}

async function expectStillIn(page: Page): Promise<void> {
  await waitForStorage(page);
  await expect(page.locator("h1")).toHaveText(/Today/);
  await expect(signInButton(page)).toHaveCount(0);
}

test.describe("sign-in stays (D271)", () => {
  test("finishing setup lands on Today still signed in, and a reload stays there", async ({ page }) => {
    await signIn(page);
    await page.goto("/setup?step=booking");
    await waitForStorage(page);
    await page.getByRole("button", { name: /skip/i }).click();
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
