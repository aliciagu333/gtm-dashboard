import { test, expect } from "@playwright/test";
import { gotoApp, waitForStorage, waitForToday, dbQuery } from "./_support";

// BP-09b: "Report a problem" (HELP.report) and the Privacy link (HELP.privacy), plus the operator
// status flag as the founder sees it. Every row asserts the screen and the stored data (BR-2).
// dbQuery is the SELECT-only e2e hook BP-03e adds to tests/e2e/_support.ts.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };

test.describe("Report a problem (BP-09b)", () => {
  test("@ctl:HELP.report empty description asks for one; review shows version and browser; Copy saves it", async ({ page, context, browserName }) => {
    if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const clean = await gotoApp(page, "/", signedIn);
    // D280: the button is at the bottom of Today, so wait for the deck above it before clicking.
    await waitForToday(page);
    await page.locator("[data-contract='HELP.report']").first().click(); // @ctl:HELP.report
    const dialog = page.getByRole("dialog", { name: /report a problem/i });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /review/i }).click();
    await expect(dialog.getByText(/describe what happened/i)).toBeVisible();
    await dialog.getByLabel(/what happened/i).fill("The review deck shows nothing after research.");
    await dialog.getByRole("button", { name: /review/i }).click();
    await expect(dialog.getByText(/version/i)).toBeVisible();
    await expect(dialog.getByText(/browser/i)).toBeVisible();
    await expect(dialog.getByText("The review deck shows nothing after research.")).toBeVisible();
    await expect(dialog.getByText(/sk-ant-|ya29\./)).toHaveCount(0);
    await dialog.getByRole("button", { name: /^copy/i }).click();
    await expect(dialog.getByText(/copied/i)).toBeVisible();
    const audit = await dbQuery<{ action: string }>(page, "select action from audit_log where action like 'help.report%'");
    expect(audit.length).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:HELP.report Open GitHub issue opens a prefilled issue page and nothing is sent by the app", async ({ page }) => {
    // e2e stays offline (D423): github.com would redirect a signed-out browser to /login.
    await page.context().route("https://github.com/**", (r) => r.fulfill({ status: 200, contentType: "text/html", body: "<p>GitHub</p>" }));
    const clean = await gotoApp(page, "/", signedIn);
    await waitForToday(page);
    const outbound: string[] = [];
    page.on("request", (r) => {
      if (r.method() !== "GET" && !r.url().startsWith("http://localhost")) outbound.push(`${r.method()} ${r.url()}`);
    });
    await page.locator("[data-contract='HELP.report']").first().click(); // @ctl:HELP.report
    const dialog = page.getByRole("dialog", { name: /report a problem/i });
    await dialog.getByLabel(/what happened/i).fill("Backup chip stays amber.");
    await dialog.getByRole("button", { name: /review/i }).click();
    const popupPromise = page.waitForEvent("popup");
    await dialog.getByRole("button", { name: /open github issue/i }).click();
    const popup = await popupPromise;
    const url = new URL(popup.url());
    expect(url.hostname).toBe("github.com");
    expect(url.pathname).toBe("/aliciagu333/gtm-dashboard/issues/new");
    expect(url.searchParams.get("body")).toContain("Backup chip stays amber.");
    await popup.close();
    expect(outbound).toEqual([]);
    const audit = await dbQuery<{ action: string }>(page, "select action from audit_log where action like 'help.report%'");
    expect(audit.length).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Privacy page (BP-09b)", () => {
  test("@ctl:HELP.privacy the footer link opens the plain privacy page naming Anthropic and Google", async ({ page }) => {
    const clean = await gotoApp(page, "/");
    // D251: click once the sign-in screen has settled (Firefox could click a footer that was re-rendering).
    await expect(page.getByRole("button", { name: /continue with google/i })).toBeVisible({ timeout: 15000 });
    await page.locator("[data-contract='HELP.privacy']").first().click(); // @ctl:HELP.privacy
    await expect(page).toHaveURL(/\/privacy\/?$/);
    await expect(page.getByRole("heading", { level: 1, name: /privacy/i })).toBeVisible();
    await expect(page.getByText(/where your data lives/i).first()).toBeVisible();
    await expect(page.getByText(/Anthropic/).first()).toBeVisible();
    await expect(page.getByText(/Google/).first()).toBeVisible();
    await expect(page.getByText(/Drive/).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /terms/i }).first()).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("the terms page opens for visitors who are not signed in", async ({ page }) => {
    const clean = await gotoApp(page, "/terms");
    await expect(page.getByRole("heading", { level: 1, name: /terms/i })).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Operator status flag (BP-09b, GC-I2)", () => {
  // page.route can't see requests a service worker lets through in WebKit; block the worker so
  // the stubbed status.json is what the app reads (D423).
  test.use({ serviceWorkers: "block" });
  test("with status.json sending off, Start sending shows the operator message and no session starts", async ({ page }) => {
    await page.route("**/status.json*", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ sending: "off", message: "Sending is paused for maintenance." }) }),
    );
    const clean = await gotoApp(page, "/settings", { ...signedIn });
    await waitForStorage(page);
    const start = page.getByRole("button", { name: /start sending/i });
    if (await start.count()) {
      await start.first().click();
      await expect(page.getByText("Sending is paused for maintenance.")).toBeVisible();
    } else {
      // No mailbox connected yet: the operator message still shows on the Sending panel.
      await expect(page.getByText("Sending is paused for maintenance.")).toBeVisible();
    }
    const sessions = await dbQuery<{ action: string }>(page, "select action from audit_log where action = 'send.session.start'");
    expect(sessions).toEqual([]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
