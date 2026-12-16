import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp, dbQuery, waitForStorage, type E2EConfig } from "./_support";

// BP-25 (D586, D587): the Tier 1 controls on screen are the source rate limit (SCALE.settings,
// cost and free-source limits) and What argues against (DISCONF.*, the approval guard, D583).
// Snooze, Follow, founder import, champion moves and the buying group are Tier 2 (D197): the
// founder-journey e2e covers them; the buying-group test is kept from tests-first c8d7b26.
// Part 2 restores the DISCONF and GROUP tests from c8d7b26 (bodies unchanged; the Save buttons
// carry their own contracts, DISCONF.set.save and DISCONF.none.save).
//
// E2E config the app honours (window.__GTM_E2E__, never in production), on top of BP-06's
// account fixture "researched" (Acme, card without against_claim):
//   stage: "series_a_plus"   contacts Jane Lee (champion), Priya Shah (economic buyer), Wei Chen
//                            (user lead), each from an acme.example team or contact page
//   group: "two"             only Jane Lee and Priya Shah (fewer than 3 roles)
//   counterSearches: 0 | 2   counter-evidence searches the researcher logged for Acme

type Cfg = E2EConfig & {
  setup?: "complete";
  stage?: "pre_seed" | "seed" | "series_a_plus";
  account?: "researched";
  group?: "two";
  counterSearches?: 0 | 2;
};
const cfg = (extra: Partial<Cfg> = {}): E2EConfig =>
  ({ autoSignedIn: true, setup: "complete", stage: "seed", ...extra }) as Cfg as E2EConfig;
const acme = (extra: Partial<Cfg> = {}): E2EConfig => cfg({ account: "researched", ...extra });
const n = async (page: Page, sql: string, params: unknown[] = []) =>
  Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`, params))[0].n);
const audits = (page: Page) => n(page, "select 1 from audit_log");

async function openAcme(page: Page, c: E2EConfig): Promise<void> {
  await gotoApp(page, "/accounts", c);
  await waitForStorage(page);
  await page.getByRole("table", { name: /accounts/i }).locator('tbody [data-contract="LIST.row"]').filter({ hasText: /acme/i }).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/accounts\/view\/?\?id=/);
}

test.describe("BP-25 What argues against (F-S2-21)", () => {
  // @ctl:DISCONF.set @ctl:DISCONF.set.save
  test("filling What argues against saves it with an audit row; before that, approval says One more answer needed", async ({ page }) => {
    await openAcme(page, acme());
    await expect(page.getByText("One more answer needed").first()).toBeVisible();
    const a0 = await audits(page);
    const field = page.locator("[data-contract='DISCONF.set']");
    await field.click();
    await page.getByRole("textbox", { name: /what argues against/i }).fill("They built their own invoice matching tool last year.");
    await page.getByRole("button", { name: /^save$/i }).last().click();
    await expect(page.getByText("One more answer needed")).toHaveCount(0);
    expect(await n(page, "select 1 from account_hypotheses h join accounts a on a.id = h.account_id where a.domain_norm = 'acme.example' and h.against_claim is not null")).toBe(1);
    expect(await audits(page)).toBe(a0 + 1);
  });

  // @ctl:DISCONF.none @ctl:DISCONF.none.save
  test("None found without 2 logged counter-searches needs a note and says why; with a note it saves", async ({ page }) => {
    await openAcme(page, acme({ counterSearches: 0 }));
    await page.locator("[data-contract='DISCONF.none']").click();
    await page.getByRole("button", { name: /^save$/i }).last().click();
    await expect(page.getByRole("alert").or(page.getByText(/counter|note/i)).first()).toBeVisible();
    expect(await n(page, "select 1 from account_hypotheses where against_none_found")).toBe(0);
    await page.getByRole("textbox", { name: /note/i }).fill("Checked reviews and their forum; nothing argues against.");
    await page.getByRole("button", { name: /^save$/i }).last().click();
    await expect(page.getByText("One more answer needed")).toHaveCount(0);
    expect(await n(page, "select 1 from account_hypotheses where against_none_found and against_none_note is not null")).toBe(1);
  });
});

test.describe("BP-25 buying group (F-S2-05 Should)", () => {
  // GROUP.view is Tier 2 (D587): kept from tests-first c8d7b26, no registry row.
  test("a Series A+ account lists roles found with sources", async ({ page }) => {
    await openAcme(page, acme({ stage: "series_a_plus" }));
    const a0 = await audits(page);
    const people0 = await n(page, "select 1 from people");
    const group = page.getByRole("region", { name: /buying group/i });
    await group.locator("[data-contract='GROUP.view']").click();
    for (const name of ["Jane Lee", "Priya Shah", "Wei Chen"]) await expect(group.getByText(name)).toBeVisible();
    await expect(group.getByRole("link", { name: /acme\.example/i }).first()).toBeVisible();
    // GROUP.view only reads ("Then data + audit: None")
    expect(await audits(page)).toBe(a0);
    expect(await n(page, "select 1 from people")).toBe(people0);
  });

  // D673: the "two" case runs in its own page (a fresh browser database); in one page the first
  // seed's third contact would still be there, because fixtures only add.
  test("with fewer than 3 roles the buying group names the missing ones", async ({ page }) => {
    await openAcme(page, acme({ stage: "series_a_plus", group: "two" }));
    const two = page.getByRole("region", { name: /buying group/i });
    await two.locator("[data-contract='GROUP.view']").click();
    await expect(two.getByText(/missing/i).first()).toBeVisible();
    const axe = await new AxeBuilder({ page }).include("main").analyze();
    expect(axe.violations).toEqual([]);
  });

  test("a seed account shows no buying-group section", async ({ page }) => {
    await openAcme(page, acme({ stage: "seed" }));
    await expect(page.getByRole("region", { name: /buying group/i })).toHaveCount(0);
  });
});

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
