import { test, expect, type Page } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage } from "./_support";

// BP-24 Tier 1 controls (tests first): the sample workspace (F-S1-03, D571). Each test checks
// the screen AND the database (BR-2): the sample lives in its own database, the real one is
// untouched, and "Clear sample data" deletes the sample database (with an audit row in the real
// log for a signed-in founder, none for a visitor).
// @ctl:SAMPLE.open @ctl:SAMPLE.back @ctl:SAMPLE.clear @ctl:SAMPLE.clear.confirm

const founder = { autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" } as const;
const n = async (page: Page, sql: string) => Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`))[0].n);
const sampleIdbs = (page: Page) =>
  page.evaluate(async () => ((await indexedDB.databases?.()) ?? []).map((d) => d.name ?? "").filter((x) => x.endsWith("sample-e2e")));

// These controls reload the page (D576). Wait for the lazy chunks to finish first, or Firefox
// reports the cancelled script load as an error (D579); several reloads need more than 30 s there.
const settle = (page: Page) => page.waitForLoadState("networkidle");

test.describe("BP-24 sample workspace", () => {
  test.setTimeout(90_000);
  // @ctl:SAMPLE.open @ctl:SAMPLE.back
  test("Try the sample company shows Sample data on every screen; Back to my workspace leaves the real data untouched", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", founder);
    await waitForStorage(page);
    const realAccounts = await n(page, "select 1 from accounts");
    const realAudit = await n(page, "select 1 from audit_log");
    await settle(page);
    await page.locator("[data-contract='SAMPLE.open']").click();
    await waitForStorage(page);
    await expect(page.getByRole("region", { name: "Sample data" })).toBeVisible();
    // The screen reads the sample database, which holds the demo company.
    expect(await n(page, "select 1 from accounts where domain_norm = 'brightwell.test'")).toBe(1);
    for (const route of ["/", "/accounts", "/settings", "/data"]) {
      await page.goto(route);
      await waitForStorage(page);
      await expect(page.getByRole("region", { name: "Sample data" }), route).toBeVisible();
    }
    // D576: the data page in the sample offers no backup, export, restore or delete.
    await page.goto("/data");
    await waitForStorage(page);
    await expect(page.getByRole("button", { name: /back up|download|export|restore|delete/i })).toHaveCount(0);
    await page.goto("/accounts");
    await waitForStorage(page);
    await expect(page.getByText("Brightwell Support").first()).toBeVisible();
    // Nothing in the sample offers approve or send.
    await expect(page.getByRole("button", { name: /^(approve|send)/i })).toHaveCount(0);
    await settle(page);
    await page.locator("[data-contract='SAMPLE.back']").click();
    await waitForStorage(page);
    await expect(page.getByRole("region", { name: "Sample data" })).toHaveCount(0);
    expect(await n(page, "select 1 from accounts")).toBe(realAccounts);
    expect(await n(page, "select 1 from accounts where domain_norm = 'brightwell.test'")).toBe(0);
    expect(await n(page, "select 1 from audit_log")).toBe(realAudit);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  // @ctl:SAMPLE.clear @ctl:SAMPLE.clear.confirm
  test("Clear sample data deletes the sample database and returns to the real workspace with one audit row", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", founder);
    await waitForStorage(page);
    const realAccounts = await n(page, "select 1 from accounts");
    const realAudit = await n(page, "select 1 from audit_log");
    await settle(page);
    await page.locator("[data-contract='SAMPLE.open']").click();
    await waitForStorage(page);
    expect(await sampleIdbs(page)).not.toEqual([]);
    await page.locator("[data-contract='SAMPLE.clear']").click();
    await settle(page);
    await page.locator("[data-contract='SAMPLE.clear.confirm']").click();
    await waitForStorage(page);
    await expect(page.getByRole("region", { name: "Sample data" })).toHaveCount(0);
    await expect(page.locator("[data-contract='SAMPLE.open']")).toBeVisible();
    expect(await sampleIdbs(page)).toEqual([]);
    expect(await n(page, "select 1 from accounts")).toBe(realAccounts);
    expect(await n(page, "select 1 from audit_log")).toBe(realAudit + 1);
    expect(await n(page, "select 1 from audit_log where action = 'sample.clear'")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  // @ctl:SAMPLE.clear @ctl:SAMPLE.clear.confirm
  test("a signed-out visitor tries the sample, clears it, and is back at sign-in", async ({ page }) => {
    const clean = await gotoApp(page, "/", { signin: "success" });
    // The sign-in page opens storage in the background; entering the sample reloads the page,
    // so let that finish first or the cancelled download counts as an error (D576, D377).
    await waitForStorage(page);
    await settle(page);
    await page.locator("[data-contract='AUTH.sample']").click();
    await waitForStorage(page);
    await expect(page.getByRole("region", { name: "Sample data" })).toBeVisible();
    expect(await n(page, "select 1 from people where email like '%@brightwell.test'")).toBe(1);
    await page.locator("[data-contract='SAMPLE.clear']").click();
    await settle(page);
    await page.locator("[data-contract='SAMPLE.clear.confirm']").click();
    await expect(page.locator("[data-contract='AUTH.google']")).toBeVisible();
    // The sign-in page still opens local storage in the background: let it finish (D576).
    await waitForStorage(page);
    await expect(page.getByRole("region", { name: "Sample data" })).toHaveCount(0);
    expect(await sampleIdbs(page)).toEqual([]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  // @ctl:SAMPLE.open @ctl:SAMPLE.clear @ctl:SAMPLE.clear.confirm
  test("a signed-out visitor who opens the sample from Settings is still a visitor: no workspace to go back to, no audit row", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { signin: "success" });
    await waitForStorage(page);
    const realAudit = await n(page, "select 1 from audit_log");
    await settle(page);
    await page.locator("[data-contract='SAMPLE.open']").click();
    await waitForStorage(page);
    await expect(page.getByRole("region", { name: "Sample data" })).toBeVisible();
    await expect(page.locator("[data-contract='SAMPLE.back']")).toHaveCount(0);
    await page.locator("[data-contract='SAMPLE.clear']").click();
    await settle(page);
    await page.locator("[data-contract='SAMPLE.clear.confirm']").click();
    await waitForStorage(page);
    await expect(page.getByRole("region", { name: "Sample data" })).toHaveCount(0);
    expect(await sampleIdbs(page)).toEqual([]);
    expect(await n(page, "select 1 from audit_log")).toBe(realAudit);
    expect(await n(page, "select 1 from audit_log where action = 'sample.clear'")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
  // D260 (beta live check): Meetings, LinkedIn, Setup and Agency waited on "Loading…" for ever in
  // the sample, because the sample opened only what Today and Accounts read.
  // @ctl:SAMPLE.open
  test("every page in the sample finishes loading, and none offers approve or send", async ({ page }) => {
    const clean = await gotoApp(page, "/", { signin: "success" });
    await waitForStorage(page);
    await settle(page);
    await page.locator("[data-contract='AUTH.sample']").click();
    await waitForStorage(page);
    for (const route of ["/meetings", "/linkedin", "/setup", "/agency", "/replies"]) {
      await page.goto(route);
      await waitForStorage(page);
      await expect(page.getByRole("region", { name: "Sample data" }), route).toBeVisible();
      await expect(page.locator("main").getByText(/^Loading/), route).toHaveCount(0, { timeout: 15_000 });
      await expect(page.getByRole("button", { name: /^(approve|send)/i }), route).toHaveCount(0);
    }
    // The pages read the sample database, and opening them queued nothing to send (D576).
    expect(await n(page, "select 1 from accounts where domain_norm = 'brightwell.test'")).toBe(1);
    expect(await n(page, "select 1 from sends")).toBe(0);
    expect(await n(page, "select 1 from audit_log where action like 'approv%' or action like 'send%' or action like 'outbox%'")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
