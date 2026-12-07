import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp, dbQuery, waitForStorage, type E2EConfig } from "./_support";

// BP-25 tests-first (tests-ahead draft): research extras on the account page /accounts/view?id=…
// (BP-06), Settings → Your data sources and Settings → Research. Every control test checks the
// screen AND the database (BR-2). Controls: ACCT.snooze, ACCT.unsnooze, ACCT.follow,
// ACCT.unfollow, EVID.import, GROUP.view, DISCONF.set, DISCONF.none, CHAMP.review, SCALE.settings.
//
// E2E config the app honours (window.__GTM_E2E__, never in production), added by BP-25 on top of
// BP-06's account fixtures:
//   account: "researched"        (BP-06) Acme, seed, awaiting_owner, card without against_claim
//   stage: "series_a_plus"       with account "researched": contacts Jane Lee (champion), Priya Shah
//                                (economic buyer), Wei Chen (user lead), each from https://acme.example/team
//   group: "two"                 only Jane Lee and Priya Shah (fewer than 3 roles)
//   counterSearches: 0 | 2       counter-evidence searches the researcher logged for Acme
//   champions: "detected"        one new champion move: Dana Lee, oldco.example -> fitco.example
//                                (founder users import), Fit Co meets the gate criteria 1–3
//   snoozed: "signal"            Acme already snoozed until a new signal
//   followed: "now"              Acme already followed, timing now

type Cfg = E2EConfig & {
  setup?: "complete";
  stage?: "pre_seed" | "seed" | "series_a_plus";
  account?: "researched";
  group?: "two";
  counterSearches?: 0 | 2;
  champions?: "detected";
  snoozed?: "signal";
  followed?: "now";
};
const cfg = (extra: Partial<Cfg> = {}): E2EConfig =>
  ({ autoSignedIn: true, setup: "complete", stage: "seed", account: "researched", ...extra }) as Cfg as E2EConfig;
const n = async (page: Page, sql: string, params: unknown[] = []) =>
  Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`, params))[0].n);
const audits = (page: Page) => n(page, "select 1 from audit_log");

async function openAcme(page: Page, c: E2EConfig): Promise<void> {
  await gotoApp(page, "/accounts", c);
  await waitForStorage(page);
  await page.getByRole("table", { name: /accounts/i }).locator('tbody [data-contract="LIST.row"]').filter({ hasText: /acme/i }).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/accounts\/view\/?\?id=/);
}

test.describe("BP-25 Snooze and Follow on the account page", () => {
  // @ctl:ACCT.snooze
  test("Snooze until a date shows Snoozed until … and writes the date with an audit row", async ({ page }) => {
    await openAcme(page, cfg());
    const a0 = await audits(page);
    await page.locator("[data-contract='ACCT.snooze']").click();
    await page.getByRole("menuitemradio", { name: /until a date/i }).or(page.getByRole("radio", { name: /until a date/i })).first().click();
    await page.getByLabel(/date/i).fill("2027-01-15");
    await page.getByRole("button", { name: /^snooze$/i }).last().click();
    await expect(page.getByText(/snoozed until/i).first()).toBeVisible();
    expect(await n(page, "select 1 from accounts where domain_norm = 'acme.example' and snoozed_until is not null")).toBe(1);
    expect(await audits(page)).toBe(a0 + 1);
  });

  // @ctl:ACCT.unsnooze
  test("Bring back now clears the snooze with an audit row", async ({ page }) => {
    await openAcme(page, cfg({ snoozed: "signal" }));
    const a0 = await audits(page);
    await page.locator("[data-contract='ACCT.unsnooze']").click();
    await expect(page.getByText(/snoozed until/i)).toHaveCount(0);
    expect(await n(page, "select 1 from accounts where domain_norm = 'acme.example' and (snooze_signal or snoozed_until is not null)")).toBe(0);
    expect(await audits(page)).toBe(a0 + 1);
  });

  // @ctl:ACCT.follow
  test("Follow in the digest shows Following and writes one follow row", async ({ page }) => {
    await openAcme(page, cfg());
    await page.locator("[data-contract='ACCT.follow']").click();
    await page.getByRole("menuitemradio", { name: /digest/i }).or(page.getByRole("radio", { name: /digest/i })).first().click();
    await expect(page.getByText(/^following/i).first()).toBeVisible();
    const rows = await dbQuery<{ timing: string }>(page, "select f.timing from account_follows f join accounts a on a.id = f.account_id where a.domain_norm = 'acme.example'");
    expect(rows).toEqual([{ timing: "digest" }]);
  });

  // @ctl:ACCT.unfollow
  test("Stop following shows Not following and removes the row", async ({ page }) => {
    await openAcme(page, cfg({ followed: "now" }));
    await page.locator("[data-contract='ACCT.unfollow']").click();
    await expect(page.getByText(/not following/i).first()).toBeVisible();
    expect(await n(page, "select 1 from account_follows")).toBe(0);
  });
});

test.describe("BP-25 What argues against (F-S2-21)", () => {
  // @ctl:DISCONF.set
  test("filling What argues against saves it with an audit row; before that, approval says One more answer needed", async ({ page }) => {
    await openAcme(page, cfg());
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

  // @ctl:DISCONF.none
  test("None found without 2 logged counter-searches needs a note and says why; with a note it saves", async ({ page }) => {
    await openAcme(page, cfg({ counterSearches: 0 }));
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
  // @ctl:GROUP.view
  test("a Series A+ account lists roles found with sources, and names the missing roles when fewer than 3", async ({ page }) => {
    await openAcme(page, cfg({ stage: "series_a_plus" }));
    const a0 = await audits(page);
    const people0 = await n(page, "select 1 from people");
    const group = page.getByRole("region", { name: /buying group/i });
    await group.locator("[data-contract='GROUP.view']").click();
    for (const name of ["Jane Lee", "Priya Shah", "Wei Chen"]) await expect(group.getByText(name)).toBeVisible();
    await expect(group.getByRole("link", { name: /acme\.example/i }).first()).toBeVisible();
    // GROUP.view only reads ("Then data + audit: None")
    expect(await audits(page)).toBe(a0);
    expect(await n(page, "select 1 from people")).toBe(people0);
    await openAcme(page, cfg({ stage: "series_a_plus", group: "two" }));
    const two = page.getByRole("region", { name: /buying group/i });
    await two.locator("[data-contract='GROUP.view']").click();
    await expect(two.getByText(/missing/i).first()).toBeVisible();
    const axe = await new AxeBuilder({ page }).include("main").analyze();
    expect(axe.violations).toEqual([]);
  });

  test("a seed account shows no buying-group section", async ({ page }) => {
    await openAcme(page, cfg({ stage: "seed" }));
    await expect(page.getByRole("region", { name: /buying group/i })).toHaveCount(0);
  });
});

test.describe("BP-25 founder evidence, champions and source limits (Settings)", () => {
  // @ctl:EVID.import
  test("importing a users CSV lists rows with source founder and reports bad rows by number", async ({ page }) => {
    await gotoApp(page, "/settings", cfg());
    await waitForStorage(page);
    const a0 = await audits(page);
    const people = await n(page, "select 1 from people");
    const file = '"name","email","company_domain","note"\r\n"Dana Lee","dana@oldco.example","oldco.example","=HYPERLINK(1)"\r\n"Bad Row","not-an-email","x.example",""\r\n';
    await page.locator("[data-contract='EVID.import']").click();
    await page.getByLabel(/what is this list/i).selectOption("users");
    await page.locator("input[type=file]").setInputFiles({ name: "users.csv", mimeType: "text/csv", buffer: Buffer.from(file) });
    await expect(page.getByText(/row 3/i).first()).toBeVisible();
    await expect(page.getByText(/founder/i).first()).toBeVisible();
    expect(await n(page, "select 1 from sources where provenance = 'founder_input'")).toBe(1);
    expect(await n(page, "select 1 from people")).toBe(people);
    expect(await audits(page)).toBeGreaterThan(a0);
  });

  // @ctl:CHAMP.review
  test("confirming a detected champion move makes the fitting company top priority", async ({ page }) => {
    await gotoApp(page, "/settings", cfg({ champions: "detected" }));
    await waitForStorage(page);
    const a0 = await audits(page);
    const move = page.locator("[data-contract='CHAMP.review']").first();
    await expect(page.getByText(/dana lee/i).first()).toBeVisible();
    await move.click(); // "Confirm move"
    await expect(page.getByText(/confirmed/i).first()).toBeVisible();
    expect(await n(page, "select 1 from champion_moves where status = 'confirmed'")).toBe(1);
    expect(await n(page, "select 1 from accounts where domain_norm = 'fitco.example' and top_priority_reason = 'champion_move'")).toBe(1);
    expect(await audits(page)).toBe(a0 + 1);
  });

  // @ctl:SCALE.settings
  test("a source limit above the published maximum is refused; a lower one saves with an audit row", async ({ page }) => {
    await gotoApp(page, "/settings", cfg());
    await waitForStorage(page);
    const a0 = await audits(page);
    const row = page.locator("[data-contract='SCALE.settings']").filter({ hasText: /companies house/i }).first();
    await row.getByRole("spinbutton").or(row.getByRole("textbox")).first().fill("700");
    await row.getByRole("button", { name: /save/i }).click();
    await expect(page.getByText(/600/).first()).toBeVisible();
    expect(await n(page, "select 1 from source_limits")).toBe(0);
    await row.getByRole("spinbutton").or(row.getByRole("textbox")).first().fill("300");
    await row.getByRole("button", { name: /save/i }).click();
    await expect(page.getByText(/saved/i).first()).toBeVisible();
    expect(await n(page, "select 1 from source_limits")).toBe(1);
    expect(await audits(page)).toBe(a0 + 1);
  });
});
