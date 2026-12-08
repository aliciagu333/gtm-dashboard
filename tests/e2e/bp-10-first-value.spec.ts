import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, scanAxe, withoutAxeFontFetch, type E2EConfig } from "./_support";

// BP-10 tests-first (tests-ahead draft, D431): first value right after setup step 2. Accounts
// stream in with progress in words; each card shows rank, at least 2 sourced reasons and a preview
// draft with the placeholder footer; nothing can be sent from here.
// Controls: FV.open, FV.source, FV.continue.
//
// E2E config the app must honour (never in production):
//   setupAt: "first_value"                   setup step 2 done (site pasted), first value starting
//   firstValue: "three" | "two" | "blocked"   the in-browser research and model fakes find 3 accounts, only 2, or can't read the site
type Cfg = E2EConfig & { setupAt?: "first_value"; firstValue?: "three" | "two" | "blocked" };
const go = (page: Page, path: string, cfg: Cfg) => gotoApp(page, path, cfg as E2EConfig);
const base: Cfg = { autoSignedIn: true, setupAt: "first_value", firstValue: "three" };

test.describe("First value (BP-10, F-S1-06)", () => {
  test("@ctl:FV.open opening a first-value card shows its rank, reasons with sources and the preview draft", async ({ page, browserName }) => {
    // @spec: prompts/BP-10-first-value.md "FV.open | First-value account card | Owner | Accounts arriving | Opens one | Account card with reasons, sources and the preview draft | None"
    const clean = await go(page, "/", base);
    await waitForStorage(page);
    const cards = page.locator("[data-contract='FV.open']");
    await expect(cards).toHaveCount(3, { timeout: 30_000 });
    await cards.first().click(); // @ctl:FV.open
    await expect(page.locator("[data-contract='FV.source']").nth(1)).toBeVisible();
    await expect(page.getByText(/added at setup/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^(send|approve|queue)/i })).toHaveCount(0);
    await expect(page.getByText(/%/)).toHaveCount(0);
    expect((await scanAxe(page, browserName)).violations).toEqual([]); // D664 shared helper
    const errors = withoutAxeFontFetch(clean.errors); // D368: axe's font fetch is not an app error
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:FV.open fewer than 3 found: says how many and what was tried", async ({ page }) => {
    // @spec: prompts/BP-10-first-value.md "Fewer than 3 found: says how many and what was tried"
    await go(page, "/", { ...base, firstValue: "two" });
    await waitForStorage(page);
    await expect(page.locator("[data-contract='FV.open']")).toHaveCount(2, { timeout: 30_000 }); // @ctl:FV.open
    await expect(page.getByText(/found 2|2 accounts/i).first()).toBeVisible();
    await expect(page.getByText(/tried|searched|looked/i).first()).toBeVisible();
  });

  test("@ctl:FV.open a site that can't be read: says plainly why nothing was found", async ({ page }) => {
    // @spec: prompts/BP-10-first-value.md "says plainly why it found nothing"
    await go(page, "/", { ...base, firstValue: "blocked" });
    await waitForStorage(page);
    await expect(page.getByText(/couldn.t read/i).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("[data-contract='FV.open']")).toHaveCount(0); // @ctl:FV.open
  });

  test("@ctl:FV.source a source link opens the source page in a new tab", async ({ page, context }) => {
    // @spec: prompts/BP-10-first-value.md "FV.source | Source link on a reason | Owner | Card open | Opens it | Source page in a new tab | None"
    await go(page, "/", base);
    await waitForStorage(page);
    await page.locator("[data-contract='FV.open']").first().click({ timeout: 30_000 });
    const link = page.locator("[data-contract='FV.source']").first();
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
    await context.route("**/*", (route) => (route.request().url().startsWith("http://localhost") ? route.continue() : route.fulfill({ status: 200, body: "source page" })));
    const [popup] = await Promise.all([page.waitForEvent("popup"), link.click()]); // @ctl:FV.source
    expect(popup.url()).toMatch(/^https:\/\//);
  });

  test("@ctl:FV.continue Continue setup goes to the next setup step", async ({ page }) => {
    // @spec: prompts/BP-10-first-value.md "FV.continue | \"Continue setup\" | Owner | First value shown | Presses it | Next setup step (inbox, legal) | None"
    await go(page, "/", base);
    await waitForStorage(page);
    await expect(page.locator("[data-contract='FV.open']").first()).toBeVisible({ timeout: 30_000 });
    await page.locator("[data-contract='FV.continue']").click(); // @ctl:FV.continue
    await page.waitForURL(/\/setup/); // a full page load: WebKit reopens the database slowly (D352)
    await waitForStorage(page);
    // D433: the next setup step after first value is step 3 "Where you are" (SCREENS_SPEC §2); the
    // inbox and legal steps (BP-11) come later, so any of them counts as "the next setup step".
    await expect(page.getByRole("heading", { name: /where you are|inbox|email|legal/i }).first()).toBeVisible();
  });
});
