import { test, expect, type Page } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, scanAxe, type E2EConfig } from "./_support";

// BP-06: the account page /accounts/view?id=… (D380, UI-32). Lean mode (D200, docs/TESTING_TIERS.md):
// only the Tier 1 controls keep a per-control e2e (PERSON.email.verify, PERSON.email.confirm,
// PERSON.region.set), plus the route, safety and design checks; the Tier 2 controls
// (ACCT.header.link, ACCT.criteria, CARD.source, CARD.wrong, ACCT.lineage, PERSON.find_more) are
// covered by the founder journey and the acceptance tests. Every control test checks the screen
// AND the database (BR-2). BP-05b's Accounts list is not merged yet, so each test opens the
// account directly by its id (looked up in the browser database).
//
// E2E config the app honours (window.__GTM_E2E__, never in production; src/lib/app/account-e2e.ts),
// on top of BP-04b's setup "complete" + stage:
//   account: "researched"   seed; Acme (acme.example): criteria 1–8 met with fresh cards, 9 not
//                           met with a card, 10 unknown; criterion 3's source re-checked as gone
//                           (so 3 is unknown, D159); hypothesis written (Why them #1, Why now #7);
//                           contacts Jane Lee (Head of Finance, champion, email valid from the
//                           team page, 2 sources: team page + trade press) and Priya Shah (CFO,
//                           economic buyer, email unverified but published on the contact page,
//                           region unknown, 1 source)
//            "no_contacts"  the same account with no contacts and no hypothesis
//            "xss"          the same with SEC-10 payloads in the company name, a quote and a person name
//   dohDown: true            the DNS-over-HTTPS fake fails (network)
//   findMore: "one" | "none" what the recorded contact-finder fake returns (Omar Diaz, or nobody)

type Cfg = E2EConfig & {
  setup?: "complete";
  stage?: "pre_seed" | "seed" | "series_a_plus";
  account?: "researched" | "no_contacts" | "xss";
  dohDown?: boolean;
  findMore?: "one" | "none";
  seedCost?: "at_cap";
};
const at = (account: Cfg["account"], extra: Partial<Cfg> = {}): E2EConfig =>
  ({ autoSignedIn: true, setup: "complete", stage: "seed", account, ...extra }) as Cfg as E2EConfig;

const n = async (page: Page, sql: string, params: unknown[] = []) =>
  Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`, params))[0].n);
const auditCount = (page: Page) => n(page, "select 1 from audit_log");

/** Opens the seeded account directly by its id (BP-05b's list is not merged yet). */
async function openAccount(page: Page, cfg: E2EConfig): Promise<string[]> {
  const clean = await gotoApp(page, "/accounts/view", cfg);
  await waitForStorage(page);
  const [row] = await dbQuery<{ id: string }>(page, "select id from accounts where domain_norm = 'acme.example'");
  await page.goto(`/accounts/view?id=${row.id}`);
  await waitForStorage(page);
  await expect(page).toHaveURL(/\/accounts\/view\/?\?id=/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return clean.errors;
}
const personRegion = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(name, "i") });
const statusLine = (page: Page) => page.getByRole("status");

test.describe("Account page: people (BP-06)", () => {
  test("@ctl:PERSON.email.verify Verify again updates the status with an audit row", async ({ page }) => {
    // @spec: prompts/BP-06 PERSON.email.verify "Status updates | email_status updated; audit row"
    const errors = await openAccount(page, at("researched"));
    const priya = personRegion(page, "Priya Shah");
    await expect(priya.getByText(/not verified|unverified/i)).toBeVisible();
    const audit0 = await auditCount(page);
    await priya.getByRole("button", { name: /verify again/i }).click(); // @ctl:PERSON.email.verify
    await expect(priya.getByText(/^verified$|valid/i)).toBeVisible();
    expect((await dbQuery<{ s: string }>(page, "select email_status as s from people where name = 'Priya Shah'"))[0].s).toBe("valid");
    expect(await auditCount(page)).toBeGreaterThan(audit0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:PERSON.email.verify provider down: a plain message; the status is unchanged", async ({ page }) => {
    // @spec: prompts/BP-06 PERSON.email.verify "Provider down: plain message; status unchanged"; AT19
    const errors = await openAccount(page, at("researched", { dohDown: true }));
    const priya = personRegion(page, "Priya Shah");
    await priya.getByRole("button", { name: /verify again/i }).click(); // @ctl:PERSON.email.verify
    await expect(page.getByText("Couldn't check right now")).toBeVisible();
    expect((await dbQuery<{ s: string }>(page, "select email_status as s from people where name = 'Priya Shah'"))[0].s).toBe("unverified");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:PERSON.email.confirm \"I confirm this address\" shows \"Confirmed by you\"; founder_confirmed with an audit row", async ({ page }) => {
    // @spec: prompts/BP-06 PERSON.email.confirm; AT18
    const errors = await openAccount(page, at("researched"));
    const priya = personRegion(page, "Priya Shah");
    const audit0 = await auditCount(page);
    await priya.getByRole("button", { name: /i confirm this address/i }).click(); // @ctl:PERSON.email.confirm
    await expect(priya.getByText("Confirmed by you")).toBeVisible();
    expect((await dbQuery<{ s: string; via: string }>(page, "select email_status as s, email_verified_via as via from people where name = 'Priya Shah'"))[0]).toEqual({ s: "founder_confirmed", via: "founder" });
    expect(await auditCount(page)).toBe(audit0 + 1);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:PERSON.region.set picks a region: saved, status line, people.region and an audit row", async ({ page }) => {
    // @spec: prompts/BP-06 PERSON.region.set "Region field (US / UK / EU / Canada / Other) | Saved; status line | people.region; audit row"
    const errors = await openAccount(page, at("researched"));
    const priya = personRegion(page, "Priya Shah");
    const field = priya.getByLabel(/^region$/i);
    for (const label of ["US", "UK", "EU", "Canada", "Other"]) await expect(field.locator("option", { hasText: label })).toHaveCount(1);
    const audit0 = await auditCount(page);
    await field.selectOption({ label: "UK" }); // @ctl:PERSON.region.set
    await expect(statusLine(page).filter({ hasText: /saved/i })).toBeVisible();
    expect((await dbQuery<{ r: string }>(page, "select region as r from people where name = 'Priya Shah'"))[0].r).toBe("uk");
    expect(await auditCount(page)).toBe(audit0 + 1);
    expect(errors, errors.join("\n")).toEqual([]);
  });

});

test.describe("Account page: route, safety and design checks (BP-06)", () => {
  test("/accounts/view?id=X renders account X when refreshed or opened directly (UI-32)", async ({ page }) => {
    // @spec: prompts/BP-06 AT15 "Given `/accounts/view?id=X` opened directly or refreshed Then account X renders"
    const errors = await openAccount(page, at("researched"));
    const url = page.url();
    const id = new URL(url).searchParams.get("id");
    expect(await n(page, "select 1 from accounts where id = $1 and name = 'Acme'", [id])).toBe(1);
    await page.reload();
    await waitForStorage(page);
    await expect(page.getByRole("heading", { level: 1, name: /acme/i })).toBeVisible();
    await page.goto("about:blank");
    await page.goto(url);
    await waitForStorage(page);
    await expect(page.getByRole("heading", { level: 1, name: /acme/i })).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("an unknown id shows a plain not-found message, not a crash", async ({ page }) => {
    // @spec: prompts/BP-06 scope routing; UI_COPY empty/error states
    const clean = await gotoApp(page, "/accounts/view?id=00000000-0000-4000-8000-000000000000", at("researched"));
    await waitForStorage(page);
    await expect(page.getByText(/couldn.t find this account/i)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("XSS payloads in the company, a quote and a person name render as text: no dialog fires (SEC-10)", async ({ page }) => {
    // @spec: docs/spec/BUG_PREVENTION.md SEC-10 "W each view is rendered in Playwright; T no `dialog` event fires"
    let dialogs = 0;
    page.on("dialog", async (d) => {
      dialogs++;
      await d.dismiss();
    });
    const errors = await openAccount(page, at("xss"));
    await page.getByRole("button", { name: /all 10 criteria/i }).click();
    await expect(page.getByText(/<img src=x onerror/).first()).toBeVisible();
    expect(dialogs).toBe(0);
    expect(await page.locator("main img[onerror], main svg[onload], main script").count()).toBe(0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("no number is shown for match or confidence, and no \"N/A\" anywhere", async ({ page }) => {
    // @spec: prompts/BP-06 AT4 "no number is shown"; critical "missing facts are named ..., never shown as \"N/A\""
    await openAccount(page, at("researched"));
    await page.getByRole("button", { name: /all 10 criteria/i }).click();
    const text = await page.evaluate(() => document.body.innerText);
    expect(text).not.toMatch(/\d\s*%|\bscore\b|\bconfidence\b|\b\d+\s*\/\s*10\b|N\/A/i);
    await expect(page.getByText(/^(Strong|Some|None)$/).first()).toBeVisible();
  });

  test("the account page has no axe violations (criteria and lineage open)", async ({ page, browserName }) => {
    // @spec: prompts/BP-06 design_checks "axe shows 0 violations"
    await openAccount(page, at("researched"));
    await page.getByRole("button", { name: /all 10 criteria/i }).click();
    await personRegion(page, "Jane Lee").getByRole("button", { name: /where this came from/i }).click();
    const results = await scanAxe(page, browserName); // D664 (#105): Firefox scans a static copy
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test("320 px: the page reflows with no sideways scroll", async ({ page }) => {
    // @spec: prompts/BP-06 design_checks "320 px reflow works"
    await page.setViewportSize({ width: 320, height: 640 });
    const errors = await openAccount(page, at("researched"));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await expect(page.getByRole("link", { name: /why now/i })).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });
});
