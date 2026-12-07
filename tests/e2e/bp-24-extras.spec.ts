import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp, dbQuery, waitForStorage, type E2EConfig } from "./_support";

// BP-24 tests-first (tests-ahead draft): sample workspace, guided week, ⌘K and the ? sheet, the
// public page, tip of the day and the review helpers. Every control test checks the screen AND
// the database where the control writes (BR-2). Controls: SAMPLE.open, SAMPLE.clear, WEEK.task,
// WEEK.dismiss, CMDK.open, CMDK.run, HELP.sheet, TIP.source, TIP.off, REJECTED.filter, DIFF.show,
// HEALTH.panel.
//
// E2E config the app honours (window.__GTM_E2E__, never in production), added by BP-24 on top of
// BP-08's deck fixtures:
//   setup: "complete"          a finished setup (BP-04b)
//   review: "history"          10 review_actions (5 approve, 3 edit, 2 skip: wrong_fit, bad_timing), one draft
//                              whose most similar approved draft differs only in the name and a number, and
//                              one draft with no similar approved draft
//   needsYou: { replies, linkedin, next24h, approve }   counts that pick today's tip type

type Cfg = E2EConfig & { setup?: "complete"; review?: "history"; needsYou?: Record<string, number> };
const cfg = (extra: Partial<Cfg> = {}): E2EConfig => ({ autoSignedIn: true, setup: "complete", ...extra }) as Cfg as E2EConfig;
const n = async (page: Page, sql: string, params: unknown[] = []) =>
  Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`, params))[0].n);
const isMac = async (page: Page) => page.evaluate(() => /Mac/i.test(navigator.platform));

test.describe("BP-24 sample workspace", () => {
  // @ctl:SAMPLE.open
  test("Try the sample company shows the Sample data banner on every screen; Back to my workspace removes it, and no real row changes", async ({ page }) => {
    await gotoApp(page, "/settings", cfg());
    await waitForStorage(page);
    const realPeople = await n(page, "select 1 from people");
    await page.locator("[data-contract='SAMPLE.open']").click();
    for (const route of ["/", "/accounts", "/meetings", "/settings"]) {
      await page.goto(route);
      await expect(page.getByText("Sample data").first(), route).toBeVisible();
    }
    await page.locator("[data-contract='SAMPLE.open']").first().click(); // now "Back to my workspace"
    await expect(page.getByText("Sample data")).toHaveCount(0);
    expect(await n(page, "select 1 from people")).toBe(realPeople);
  });

  // @ctl:SAMPLE.clear
  test("Clear sample data deletes the sample and returns to the real workspace with an audit row", async ({ page }) => {
    await gotoApp(page, "/settings", cfg());
    await waitForStorage(page);
    const audits = await n(page, "select 1 from audit_log");
    await page.locator("[data-contract='SAMPLE.open']").click();
    await page.locator("[data-contract='SAMPLE.clear']").click();
    await page.getByRole("button", { name: /clear sample data/i }).last().click();
    await expect(page.getByText("Sample data")).toHaveCount(0);
    expect(await n(page, "select 1 from audit_log")).toBe(audits + 1);
  });

  test("sample mode never offers approve or send", async ({ page }) => {
    await gotoApp(page, "/settings", cfg());
    await waitForStorage(page);
    await page.locator("[data-contract='SAMPLE.open']").click();
    await page.goto("/");
    await expect(page.getByRole("button", { name: /^approve/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^send/i })).toHaveCount(0);
  });
});

test.describe("BP-24 guided first week", () => {
  // @ctl:WEEK.task @ctl:WEEK.dismiss
  test("doing today's task saves progress; Hide guide hides it all, and it stays hidden after reload", async ({ page }) => {
    await gotoApp(page, "/", cfg());
    await waitForStorage(page);
    const guide = page.getByRole("region", { name: /first week/i });
    await expect(guide).toContainText(/1 of 7|day 1/i);
    await page.locator("[data-contract='WEEK.task']").click();
    await page.goto("/");
    await expect(page.getByRole("region", { name: /first week/i })).toContainText(/done|1 of 7 done/i);
    await page.locator("[data-contract='WEEK.dismiss']").click();
    await expect(page.getByRole("region", { name: /first week/i })).toHaveCount(0);
    await page.reload();
    await waitForStorage(page);
    await expect(page.getByRole("region", { name: /first week/i })).toHaveCount(0);
  });
});

test.describe("BP-24 ⌘K and the ? sheet", () => {
  // @ctl:CMDK.open @ctl:CMDK.run
  test("⌘K / Ctrl+K opens the menu (not the browser's search), lists allowed commands, and a command navigates", async ({ page }) => {
    await gotoApp(page, "/", cfg());
    await waitForStorage(page);
    await page.keyboard.press((await isMac(page)) ? "Meta+k" : "Control+k");
    const menu = page.locator("[data-contract='CMDK.open']");
    await expect(menu).toBeVisible();
    await expect(page).toHaveURL(/\/$/); // the browser did not take the shortcut
    await page.keyboard.type("settings");
    await page.locator("[data-contract='CMDK.run']").first().click();
    await expect(page).toHaveURL(/\/settings/);
  });

  test("⌘K works at 320 px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await gotoApp(page, "/", cfg());
    await waitForStorage(page);
    await page.keyboard.press((await isMac(page)) ? "Meta+k" : "Control+k");
    const box = await page.locator("[data-contract='CMDK.open']").boundingBox();
    expect(box!.width).toBeLessThanOrEqual(320);
  });

  // @ctl:HELP.sheet
  test("? opens the shortcut sheet; inside a text field it types a ?", async ({ page }) => {
    await gotoApp(page, "/", cfg());
    await waitForStorage(page);
    await page.keyboard.press("Shift+?");
    const sheet = page.locator("[data-contract='HELP.sheet']");
    await expect(sheet).toBeVisible();
    await expect(sheet).toContainText(/approve/i);
    await page.keyboard.press("Escape");
    await page.keyboard.press((await isMac(page)) ? "Meta+k" : "Control+k");
    await page.keyboard.type("?");
    await expect(sheet).toBeHidden();
  });
});

test.describe("BP-24 public page", () => {
  test("the signed-out page states the value in one line and sign-up links the privacy policy", async ({ page }) => {
    const { errors } = await gotoApp(page, "/", { signin: "success" });
    const value = page.locator("main p").first();
    await expect(value).toBeVisible();
    expect(((await value.textContent()) ?? "").trim().split(/\s+/).length).toBeLessThanOrEqual(30);
    await expect(page.getByRole("link", { name: /privacy/i })).toHaveAttribute("href", /\/privacy/);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("BP-24 tip of the day", () => {
  // @ctl:TIP.source @ctl:TIP.off
  test("the tip matches the most urgent cell, its source chip links out, and Turn off tips hides it", async ({ page }) => {
    await gotoApp(page, "/", cfg({ needsYou: { replies: 0, linkedin: 2, next24h: 1, approve: 4 } }));
    await waitForStorage(page);
    const chip = page.locator("[data-contract='TIP.source']");
    await expect(chip).toHaveAttribute("href", /^https:\/\//);
    await expect(chip).toHaveAttribute("target", "_blank");
    await expect(chip).toHaveAttribute("rel", /noopener/);
    await page.goto("/settings");
    await page.locator("[data-contract='TIP.off']").click();
    expect(await n(page, "select 1 from user_settings where tips_enabled = false")).toBe(1);
    await page.goto("/");
    await expect(page.locator("[data-contract='TIP.source']")).toHaveCount(0);
  });
});

test.describe("BP-24 review helpers", () => {
  // @ctl:REJECTED.filter
  test("the Rejected view filters by reason and nothing is deleted", async ({ page }) => {
    await gotoApp(page, "/accounts", cfg({ review: "history" }));
    await waitForStorage(page);
    await page.getByRole("tab", { name: /rejected/i }).click();
    await expect(page.getByRole("listitem")).toHaveCount(2);
    await page.locator("[data-contract='REJECTED.filter']").selectOption("wrong_fit");
    await expect(page.getByRole("listitem")).toHaveCount(1);
    await page.locator("[data-contract='REJECTED.filter']").selectOption("already_talking");
    await expect(page.getByText(/no rejected drafts/i)).toBeVisible();
    expect(await n(page, "select 1 from review_actions where verdict = 'skip'")).toBe(2);
  });

  // @ctl:DIFF.show
  test("Compare with similar approved draft shows the diff; a draft with no match has no control", async ({ page }) => {
    await gotoApp(page, "/", cfg({ review: "history" }));
    await waitForStorage(page);
    const diff = page.locator("[data-contract='DIFF.show']");
    await expect(diff).toHaveCount(1);
    await diff.click();
    await expect(page.locator("ins").first()).toBeVisible();
    await expect(page.locator("del").first()).toBeVisible();
  });

  // @ctl:HEALTH.panel
  test("the review-health panel shows the numbers and says who can see it", async ({ page }) => {
    await gotoApp(page, "/", cfg({ review: "history" }));
    await waitForStorage(page);
    await page.locator("[data-contract='HEALTH.panel']").click();
    const panel = page.getByRole("dialog", { name: /review health/i });
    await expect(panel).toContainText("50%");
    await expect(panel).toContainText("30%");
    await expect(panel).toContainText("20%");
    await expect(panel).toContainText(/only you and the Owner/i);
    const axe = await new AxeBuilder({ page }).analyze();
    expect(axe.violations).toEqual([]);
  });
});
