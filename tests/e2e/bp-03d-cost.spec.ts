import { test, expect } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, scanAxe } from "./_support";

// BP-03d: Settings -> Cost (daily limit, meter, "View as table", job health line) and the
// test-only bulk-run estimate route (BP-05b adds the real button). Every control test checks
// the screen AND the database (BR-2). Controls: SETTINGS.cost.cap, SETTINGS.cost.table,
// BULK.estimate.confirm, BULK.estimate.cancel.

const settings = { autoSignedIn: true } as const;
const capOf = async (page: import("@playwright/test").Page) =>
  Number((await dbQuery<{ c: string }>(page, "select cost_cap_usd as c from workspaces limit 1"))[0].c);
const auditCount = async (page: import("@playwright/test").Page, action: string) =>
  Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action = $1", [action]))[0].n);

test.describe("Settings -> Cost (BP-03d)", () => {
  test("@ctl:SETTINGS.cost.cap saves a new daily limit; the meter recalculates", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", settings);
    await waitForStorage(page);
    await expect(page.getByText(/of \$3\.00/)).toBeVisible();
    await page.getByLabel(/^daily limit \(US/i).fill("5");
    await page.locator('[data-contract="SETTINGS.cost.cap"]').click(); // @ctl:SETTINGS.cost.cap
    await expect(page.getByText(/^Saved\./)).toBeVisible();
    await expect(page.getByText(/of \$5\.00/)).toBeVisible();
    expect(await capOf(page)).toBe(5);
    expect(await auditCount(page, "settings.cost.cap")).toBe(1);
    await expect(page.getByText(/spend limit in your Anthropic Console/i)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETTINGS.cost.cap below today's spend warns that research pauses now", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { ...settings, seedCost: "spent_two" });
    await waitForStorage(page);
    await expect(page.getByText(/\$2\.00 of \$3\.00/)).toBeVisible();
    await page.getByLabel(/^daily limit \(US/i).fill("1");
    await page.locator('[data-contract="SETTINGS.cost.cap"]').click(); // @ctl:SETTINGS.cost.cap
    await expect(page.getByText(/research pauses now/i)).toBeVisible();
    expect(await capOf(page)).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETTINGS.cost.cap an invalid amount shows a field message and saves nothing", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", settings);
    await waitForStorage(page);
    await expect(page.getByText(/of \$3\.00/)).toBeVisible();
    await page.getByLabel(/^daily limit \(US/i).fill("abc");
    await page.locator('[data-contract="SETTINGS.cost.cap"]').click(); // @ctl:SETTINGS.cost.cap
    await expect(page.getByText(/enter a dollar amount/i)).toBeVisible();
    await expect(page.getByLabel(/^daily limit \(US/i)).toHaveAttribute("aria-invalid", "true");
    expect(await capOf(page)).toBe(3);
    expect(await auditCount(page, "settings.cost.cap")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETTINGS.cost.table shows the same daily values as a table and changes nothing", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { ...settings, seedCost: "runs" });
    await waitForStorage(page);
    await expect(page.getByText(/\$0\.40 of \$3\.00/)).toBeVisible();
    const before = await dbQuery<{ v: string }>(page, "select value as v from app_meta where name = 'change_counter'");
    await page.getByRole("button", { name: /view as table/i }).click(); // @ctl:SETTINGS.cost.table
    const table = page.getByRole("table", { name: /ai cost per day/i });
    await expect(table).toBeVisible();
    await expect(table.getByRole("row")).toHaveCount(8); // header + 7 days
    await expect(table.getByRole("cell", { name: "$0.40" })).toBeVisible();
    await expect(table.getByRole("cell", { name: "$0.25" })).toBeVisible();
    await expect(table.getByRole("columnheader", { name: /per meeting/i })).toBeVisible();
    await expect(table.getByRole("cell", { name: "–" }).first()).toBeVisible();
    const after = await dbQuery<{ v: string }>(page, "select value as v from app_meta where name = 'change_counter'");
    expect(after).toEqual(before);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SETTINGS.cost.table no runs yet shows the empty state instead of a chart", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", settings);
    await waitForStorage(page);
    await expect(page.getByText(/no ai runs yet/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /view as table/i })).toHaveCount(0);
    expect(Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from cost_ledger"))[0].n)).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("at the cap the meter says research and drafting are paused and when it resets", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { ...settings, seedCost: "at_cap" });
    await waitForStorage(page);
    await expect(page.getByText(/reached today's daily limit/i)).toBeVisible();
    await expect(page.getByText(/resets/i).first()).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("a job whose heartbeat is older than twice its period shows as stopped on the health line", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", { ...settings, seedHeartbeat: "stale" });
    await waitForStorage(page);
    await expect(page.getByText(/reply check/i)).toBeVisible();
    await expect(page.getByText(/stopped/i).first()).toBeVisible();
    expect(Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from scheduled_heartbeats"))[0].n)).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("the Cost section has no axe violations and reflows at 320px", async ({ page, browserName }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await gotoApp(page, "/settings", { ...settings, seedCost: "runs", seedHeartbeat: "stale" });
    await waitForStorage(page);
    await expect(page.getByText(/\$0\.40 of \$3\.00/)).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    const results = await scanAxe(page, browserName); // D664: Firefox scans a static copy
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});

test.describe("Bulk-run estimate (test-only route, BP-03d)", () => {
  test("@ctl:BULK.estimate.confirm a first run of 11 is capped at 10; Start reserves cost and creates run rows", async ({ page }) => {
    const clean = await gotoApp(page, "/test/bulk-run", { autoSignedIn: true, bulkAccounts: 11 });
    await waitForStorage(page);
    await expect(page.getByText(/estimated cost: up to \$/i)).toBeVisible();
    await expect(page.getByText(/first bulk run is limited to 10 accounts/i)).toBeVisible();
    await page.getByRole("button", { name: /^start$/i }).click(); // @ctl:BULK.estimate.confirm
    await expect(page.getByText(/started: researching 10 accounts/i)).toBeVisible();
    const runs = await dbQuery<{ requested_count: number; accepted_count: number; status: string }>(
      page,
      "select requested_count, accepted_count, status from bulk_runs",
    );
    expect(runs).toEqual([{ requested_count: 11, accepted_count: 10, status: "started" }]);
    const reserved = await dbQuery<{ s: string }>(page, "select coalesce(sum(reserved_usd),0) as s from cost_ledger where status = 'reserved'");
    expect(Number(reserved[0].s)).toBeGreaterThan(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:BULK.estimate.confirm over the cap: refused with the reason; nothing reserved", async ({ page }) => {
    const clean = await gotoApp(page, "/test/bulk-run", { autoSignedIn: true, bulkAccounts: 3, seedCost: "at_cap" });
    await waitForStorage(page);
    await page.getByRole("button", { name: /^start$/i }).click(); // @ctl:BULK.estimate.confirm
    await expect(page.getByText(/not started/i)).toBeVisible();
    await expect(page.getByText(/daily limit/i).first()).toBeVisible();
    expect(Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from bulk_runs"))[0].n)).toBe(0);
    expect(Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from cost_ledger where status = 'reserved'"))[0].n)).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:BULK.estimate.cancel closes the estimate and reserves nothing", async ({ page }) => {
    const clean = await gotoApp(page, "/test/bulk-run", { autoSignedIn: true, bulkAccounts: 4 });
    await waitForStorage(page);
    await expect(page.getByText(/estimated cost: up to \$/i)).toBeVisible();
    await page.getByRole("button", { name: /^cancel$/i }).click(); // @ctl:BULK.estimate.cancel
    await expect(page.getByText(/estimated cost: up to \$/i)).toHaveCount(0);
    await expect(page.getByText(/nothing was spent/i)).toBeVisible();
    expect(Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from cost_ledger"))[0].n)).toBe(0);
    expect(Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from bulk_runs"))[0].n)).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("the bulk-run route has no axe violations", async ({ page, browserName }) => {
    await gotoApp(page, "/test/bulk-run", { autoSignedIn: true, bulkAccounts: 11 });
    await waitForStorage(page);
    await expect(page.getByText(/estimated cost: up to \$/i)).toBeVisible();
    const results = await scanAxe(page, browserName); // D664: Firefox scans a static copy
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
