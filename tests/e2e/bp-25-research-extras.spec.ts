import { test, expect, type Page } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, type E2EConfig } from "./_support";

// BP-25 part 1 (D586, D587): the one Tier 1 control on screen now is the source rate limit
// (SCALE.settings, cost and free-source limits). Snooze, Follow, founder import and champion
// moves are Tier 2 (D197): the founder-journey e2e covers them. The account-page tests for
// What argues against (DISCONF.*, Tier 1) and the buying group come back with part 2, after
// BP-06 and BP-09 merge (tests-first c8d7b26).

const cfg = (): E2EConfig => ({ autoSignedIn: true, setup: "complete", stage: "seed" }) as E2EConfig;
const n = async (page: Page, sql: string, params: unknown[] = []) =>
  Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`, params))[0].n);
const audits = (page: Page) => n(page, "select 1 from audit_log");

test.describe("BP-25 founder evidence, champions and source limits (Settings)", () => {
  // @ctl:SCALE.settings @ctl:SCALE.settings.save
  test("a source limit above the published maximum is refused; a lower one saves with an audit row", async ({ page }) => {
    const clean = await gotoApp(page, "/settings", cfg());
    await waitForStorage(page);
    const a0 = await audits(page);
    const row = page.locator("[data-contract='SCALE.settings']").filter({ hasText: /companies house/i }).first();
    await row.getByRole("spinbutton").fill("700");
    await row.getByRole("button", { name: /save/i }).click();
    await expect(row.getByRole("alert")).toContainText("600");
    expect(await n(page, "select 1 from source_limits")).toBe(0);
    await row.getByRole("spinbutton").fill("300");
    await row.getByRole("button", { name: /save/i }).click();
    await expect(row.getByText(/saved/i)).toBeVisible();
    const rows = await dbQuery<{ host: string; per_minute: number }>(page, "select host, per_minute from source_limits");
    expect(rows.map((r) => [r.host, Number(r.per_minute)])).toEqual([["api.company-information.service.gov.uk", 60]]);
    expect(await audits(page)).toBe(a0 + 1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
