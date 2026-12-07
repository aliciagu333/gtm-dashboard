import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp, dbQuery, waitForStorage, type E2EConfig } from "./_support";

// BP-06 tests-first (tests-ahead draft): the account page /accounts/view?id=… (D380, UI-32):
// header links, All 10 criteria, evidence cards (source link, Wrong), the per-person lineage
// panel, email Verify again / I confirm, region and Find another contact. Every control test
// checks the screen AND the database (BR-2). Controls: ACCT.header.link, ACCT.criteria,
// CARD.source, CARD.wrong, ACCT.lineage, PERSON.email.verify, PERSON.region.set,
// PERSON.find_more, PERSON.email.confirm.
//
// E2E config the app honours (window.__GTM_E2E__, never in production), added by BP-06 on top of
// BP-04b's setup: "complete" + stage and BP-05b's Accounts list:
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
//   seedCost: "at_cap"       (BP-03d) today's spend at the daily limit

type Cfg = E2EConfig & {
  setup?: "complete";
  stage?: "pre_seed" | "seed" | "series_a_plus";
  accounts?: "list";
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

/** Opens Accounts, then the account through its list row (BP-05b LIST.row). */
async function openAccount(page: Page, cfg: E2EConfig, company: RegExp = /acme/i): Promise<string[]> {
  const clean = await gotoApp(page, "/accounts", cfg);
  await waitForStorage(page);
  await page.getByRole("table", { name: /accounts/i }).locator('tbody [data-contract="LIST.row"]').filter({ hasText: company }).getByRole("link").first().click();
  await expect(page).toHaveURL(/\/accounts\/view\/?\?id=/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return clean.errors;
}
const personRegion = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(name, "i") });
const statusLine = (page: Page) => page.getByRole("status");

test.describe("Account page: header, criteria and cards (BP-06)", () => {
  test("@ctl:ACCT.header.link Why now scrolls to and highlights its evidence card; no data change", async ({ page }) => {
    // @spec: prompts/BP-06 ACCT.header.link "Scrolls to and highlights that evidence card"; AT1
    const errors = await openAccount(page, at("researched"));
    const audit0 = await auditCount(page);
    for (const label of [/why now/i, /why them/i, /best person/i]) await expect(page.getByRole("link", { name: label })).toBeVisible();
    await page.getByRole("link", { name: /why now/i }).click(); // @ctl:ACCT.header.link
    const target = page.locator(":target, [data-highlighted='true']").first();
    await expect(target).toBeVisible();
    await expect(target).toBeInViewport();
    await expect(target).toContainText(/reconcil|hiring|analyst/i);
    expect(await auditCount(page)).toBe(audit0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:ACCT.header.link missing contact: Best person is a gap note, not a link", async ({ page }) => {
    // @spec: prompts/BP-06 ACCT.header.link "Missing: gap note instead of a link"
    const errors = await openAccount(page, at("no_contacts"));
    await expect(page.getByRole("link", { name: /best person/i })).toHaveCount(0);
    await expect(page.getByText(/^We couldn.t confirm/).first()).toBeVisible();
    expect(await n(page, "select 1 from people")).toBe(0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:ACCT.criteria \"All 10 criteria\" lists met / not met / unknown with source and date", async ({ page }) => {
    // @spec: prompts/BP-06 ACCT.criteria "Each criterion met / not met / unknown with source and date"; AT3
    const errors = await openAccount(page, at("researched"));
    const toggle = page.getByRole("button", { name: /all 10 criteria/i });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click(); // @ctl:ACCT.criteria
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    const items = page.locator(`#${await toggle.getAttribute("aria-controls")} li`);
    await expect(items).toHaveCount(10);
    await expect(items.filter({ hasText: /not met/i })).toHaveCount(1);
    await expect(items.filter({ hasText: /We couldn.t confirm/ })).toHaveCount(2); // #3 (source gone) and #10
    await expect(page.getByText(/N\/A/)).toHaveCount(0);
    expect(await n(page, "select 1 from criterion_checks where state = 'unknown'")).toBe(2);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:CARD.source opens the stored source in a new tab with noopener", async ({ page, context }) => {
    // @spec: prompts/BP-06 CARD.source "Opens the page in a new tab (noopener)"
    const errors = await openAccount(page, at("researched"));
    const link = page.locator('[data-contract="CARD.source"]').first();
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
    const href = (await link.getAttribute("href")) ?? "";
    expect(href).toMatch(/^https:\/\//);
    expect(await n(page, "select 1 from sources where url = $1 and outcome = 'ok'", [href])).toBeGreaterThan(0);
    await context.route("**/*", (r) => (r.request().url() === href ? r.fulfill({ status: 200, body: "source page" }) : r.continue()));
    const [popup] = await Promise.all([page.waitForEvent("popup"), link.click()]); // @ctl:CARD.source
    expect(popup.url()).toBe(href);
    expect(await popup.evaluate(() => window.opener)).toBeNull();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:CARD.source a gone source reads \"Source no longer available\" with no link; its criterion is unknown", async ({ page }) => {
    // @spec: prompts/BP-06 CARD.source "Dead link: shown as \"Source no longer available\" and the criterion is already unknown"
    const errors = await openAccount(page, at("researched"));
    const gone = page.locator("article", { hasText: "Source no longer available" });
    await expect(gone).toHaveCount(1);
    await expect(gone.locator('[data-contract="CARD.source"]')).toHaveCount(0);
    expect(
      await n(page, "select 1 from criterion_checks k join icp_criteria c on c.id = k.criterion_id where c.position = 3 and k.state = 'unknown'"),
    ).toBe(1);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:CARD.wrong flags a card with a note: marked, criterion unknown, status line, learning event, audit; Undo restores", async ({ page }) => {
    // @spec: prompts/BP-06 CARD.wrong; AT5
    const errors = await openAccount(page, at("researched"));
    const audit0 = await auditCount(page);
    const card = page.locator("article").filter({ has: page.locator('[data-contract="CARD.wrong"]') }).nth(1);
    await card.locator('[data-contract="CARD.wrong"]').click(); // @ctl:CARD.wrong
    await page.getByLabel(/what.s wrong|note/i).fill("They moved off spreadsheets last year");
    await page.getByRole("button", { name: /mark wrong|confirm/i }).click(); // @ctl:CARD.wrong
    await expect(statusLine(page).filter({ hasText: /marked wrong/i })).toBeVisible();
    await expect(card).toContainText(/marked wrong/i);
    expect(await n(page, "select 1 from events where type = 'evidence_wrong'")).toBe(1);
    expect(await n(page, "select 1 from evidence_claims where flagged_wrong_at is not null")).toBe(1);
    expect(await n(page, "select 1 from criterion_checks k join evidence_claims e on e.id = k.claim_id where e.flagged_wrong_at is not null and k.state <> 'unknown'")).toBe(0);
    expect(await auditCount(page)).toBeGreaterThan(audit0);
    await page.getByRole("button", { name: /^undo$/i }).click();
    await expect.poll(() => n(page, "select 1 from evidence_claims where flagged_wrong_at is not null")).toBe(0);
    expect(await n(page, "select 1 from events where type = 'evidence_wrong'")).toBe(1); // append-only
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("Account page: people (BP-06)", () => {
  test("@ctl:ACCT.lineage \"Where this came from\" lists both sources with dates and links, and \"No messages yet\"", async ({ page }) => {
    // @spec: prompts/BP-06 ACCT.lineage; AT13
    const errors = await openAccount(page, at("researched"));
    const jane = personRegion(page, "Jane Lee");
    await jane.getByRole("button", { name: /where this came from/i }).click(); // @ctl:ACCT.lineage
    const panel = page.getByRole("region", { name: /where this came from/i });
    await expect(panel.getByRole("link")).toHaveCount(2);
    await expect(panel.getByText("No messages yet")).toBeVisible();
    for (const l of await panel.getByRole("link").all()) expect(await l.getAttribute("href")).toMatch(/^https:\/\//);
    expect(await n(page, "select 1 from people where name = 'Jane Lee'")).toBe(1);
    expect(errors, errors.join("\n")).toEqual([]);
  });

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

  test("@ctl:PERSON.find_more finds another contact: a new person and a run row", async ({ page }) => {
    // @spec: prompts/BP-06 PERSON.find_more "New contact appears | Run row; people row"
    const errors = await openAccount(page, at("researched", { findMore: "one" }));
    const people0 = await n(page, "select 1 from people");
    const runs0 = await n(page, "select 1 from agent_runs");
    await page.getByRole("button", { name: /find another contact/i }).click(); // @ctl:PERSON.find_more
    await expect(personRegion(page, "Omar Diaz")).toBeVisible();
    expect(await n(page, "select 1 from people")).toBe(people0 + 1);
    expect(await n(page, "select 1 from agent_runs")).toBeGreaterThan(runs0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:PERSON.find_more nobody else: \"No one else found, with sources checked\"", async ({ page }) => {
    // @spec: prompts/BP-06 PERSON.find_more "or \"No one else found, with sources checked\""
    const errors = await openAccount(page, at("researched", { findMore: "none" }));
    const people0 = await n(page, "select 1 from people");
    await page.getByRole("button", { name: /find another contact/i }).click(); // @ctl:PERSON.find_more
    await expect(page.getByText("No one else found, with sources checked")).toBeVisible();
    expect(await n(page, "select 1 from people")).toBe(people0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:PERSON.find_more over the cost cap: refused with the reason", async ({ page }) => {
    // @spec: prompts/BP-06 PERSON.find_more "Over the cost cap: refused with the reason"
    const errors = await openAccount(page, at("researched", { findMore: "one", seedCost: "at_cap" }));
    const people0 = await n(page, "select 1 from people");
    await page.getByRole("button", { name: /find another contact/i }).click(); // @ctl:PERSON.find_more
    await expect(page.getByText(/daily limit/i).first()).toBeVisible();
    expect(await n(page, "select 1 from people")).toBe(people0);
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
    const errors = await openAccount(page, at("xss"), /img|script|svg/i);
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

  test("the account page has no axe violations (criteria and lineage open)", async ({ page }) => {
    // @spec: prompts/BP-06 design_checks "axe shows 0 violations"
    await openAccount(page, at("researched"));
    await page.getByRole("button", { name: /all 10 criteria/i }).click();
    await personRegion(page, "Jane Lee").getByRole("button", { name: /where this came from/i }).click();
    const results = await new AxeBuilder({ page }).analyze();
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
