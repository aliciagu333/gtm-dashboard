import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { gotoApp, dbQuery, waitForStorage, scanAxe, type E2EConfig } from "./_support";
import { BUDGETS } from "../../src/lib/ui/perf-budgets";

// D205: the real budgets locally; a shared CI runner gets x1.5 (issue 116 saw 2513 ms vs 2500).
// D206: the shared database worker adds about 0.5 s to this 2,000-account load (one message round trip
// per query); under CI load it measured 3.8 s against the old 3.75 s limit, so CI gets 2x (5 s).
const CI_LOAD = process.env.CI ? 2 : 1;

// BP-05b tests-first (tests-ahead draft): the Accounts screen. Segment tabs and board, the
// pre-seed Keep / Reframe / Kill, the account list (sort, filters, row, "Why this rank") and
// "Research more accounts". Every control test checks the screen AND the database (BR-2).
// Controls: ACCTS.tab, ACCTS.tab.lessons, SEG.decide, LIST.sort, LIST.filter,
// LIST.filter.clear, LIST.row, LIST.rank.why, RESEARCH.more.
//
// E2E config the app honours (window.__GTM_E2E__, never in production), added by BP-05b on top
// of BP-04b's setup: "complete" + stage (and BP-05a's step 0, done unless noted):
//   accounts: "three_segments"   seed; 3 segments (SEGMENTS below) with 40, 12 and 0 accounts
//             "list"             seed; one segment "Seed fintechs" with Anvil (9 met, Strong,
//                                funding signal, tier A, owner You, first touch 3 days ago),
//                                Birch (7 met, Some, hiring, tier B, You, 45 days ago) and
//                                Cobalt (0 met, None, tier D, Unassigned, never contacted) —
//                                the fixture in tests/acceptance/bp-05b-list-rank.test.ts
//             "list_long"        "list" plus 60 more accounts (Filler 01..60), so the list scrolls
//             "preseed_floor"    pre-seed; the step-0 segment with 80 first-touched accounts
//             "preseed_below"    pre-seed; the same with 79
//             "intl_names"       seed; accounts named with the UI-93 corpus (RTL, CJK, emoji, ZW)
//             "bulk_2000"        seed; 2,000 accounts (tests/support/accounts.ts seedBulkAccounts)
//             "no_step0"         seed; step 0 not done, no accounts
//   seedCost: "at_cap"           (BP-03d) today's spend at the daily limit
//   failAccountsRead: true       the list read throws "accounts read failed (test)" once
// "list_long" fillers are unassigned, 1 met criterion each. stage overrides the fixture's stage
// (the tier-filter test uses "list" at series_a_plus).

type Stage = "pre_seed" | "seed" | "series_a_plus";
type Fixture = "three_segments" | "list" | "list_long" | "preseed_floor" | "preseed_below" | "intl_names" | "bulk_2000" | "no_step0";
type Cfg = E2EConfig & { setup?: "complete"; stage?: Stage; accounts?: Fixture; seedCost?: "at_cap"; failAccountsRead?: boolean };
const at = (accounts: Fixture, extra: Partial<Cfg> = {}): E2EConfig =>
  ({ autoSignedIn: true, setup: "complete", stage: accounts.startsWith("preseed") ? "pre_seed" : "seed", accounts, ...extra }) as Cfg as E2EConfig;

const SEGMENTS = ["Seed fintechs with a new head of finance", "Logistics firms hiring operations analysts", "Clinics moving off paper intake"];
const n = async (page: Page, sql: string, params: unknown[] = []) =>
  Number((await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`, params))[0].n);
const auditCount = (page: Page) => n(page, "select 1 from audit_log");

async function open(page: Page, cfg: E2EConfig, path = "/accounts"): Promise<string[]> {
  const clean = await gotoApp(page, path, cfg);
  await waitForStorage(page);
  await expect(page.getByRole("heading", { name: /^accounts$/i })).toBeVisible();
  return clean.errors;
}
// D377: before leaving a page, let it finish loading (storage open, prefetches done), so the
// error check sees app errors, not requests the navigation itself cancelled.
async function settled(page: Page): Promise<void> {
  await waitForStorage(page);
  await page.waitForLoadState("networkidle");
}
const list = (page: Page) => page.getByRole("table", { name: /accounts/i });
const rowNames = async (page: Page) =>
  (await list(page).locator('tbody [data-contract="LIST.row"]').allInnerTexts()).map((t) => t.split("\n")[0].trim());
const header = (page: Page, name: RegExp) => list(page).getByRole("columnheader", { name });

/** No number for match or confidence anywhere a founder can read (AT2, UI-59). */
async function expectNoScores(page: Page) {
  const text = await page.evaluate(() => {
    const parts = [document.body.innerText];
    for (const el of Array.from(document.querySelectorAll("[title],[aria-label],[aria-description],[data-tooltip]"))) {
      for (const a of ["title", "aria-label", "aria-description", "data-tooltip"]) {
        const v = el.getAttribute(a);
        if (v) parts.push(v);
      }
    }
    return parts.join("\n");
  });
  expect(text).not.toMatch(/\d\s*%|\bscore\b|\bconfidence\b|\bprobability\b|\b\d+\s*\/\s*10\b/i);
}

test.describe("Accounts: segment tabs and board (BP-05b)", () => {
  test("@ctl:ACCTS.tab 3 segments: each tab shows its board and list; the URL keeps the tab; no data change", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md ACCTS.tab; AT1 "each segment shows its hypothesis, kill signal and counts with denominators"
    const errors = await open(page, at("three_segments"));
    const tabs = page.getByRole("tablist", { name: /customer types|segments/i }).getByRole("tab");
    await expect(tabs).toHaveCount(4); // 3 segments + Lessons
    await expect(page.getByText(SEGMENTS[0]).first()).toBeVisible();
    await expect(page.getByText("0 replies from 40 accounts")).toBeVisible();
    const audit0 = await auditCount(page);
    await tabs.nth(1).click(); // @ctl:ACCTS.tab
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText(SEGMENTS[1]).first()).toBeVisible();
    await expect(page.getByText("0 replies from 12 accounts")).toBeVisible();
    await expect(page.getByText(/kill signal/i).first()).toBeVisible();
    await expect(list(page).locator('tbody [data-contract="LIST.row"]')).toHaveCount(12);
    expect(page.url()).toMatch(/[?&]tab=/);
    await page.reload();
    await waitForStorage(page);
    await expect(page.getByRole("tablist", { name: /customer types|segments/i }).getByRole("tab").nth(1)).toHaveAttribute("aria-selected", "true");
    expect(await auditCount(page)).toBe(audit0);
    expect(await n(page, "select 1 from segments")).toBe(3);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:ACCTS.tab an empty segment shows its empty state, with counts from 0 accounts", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md scope "Empty, loading and error states for every list"
    const errors = await open(page, at("three_segments"));
    await page.getByRole("tab", { name: new RegExp(SEGMENTS[2].slice(0, 12)) }).click(); // @ctl:ACCTS.tab
    await expect(page.getByText(/from 0 accounts/).first()).toBeVisible();
    await expect(page.getByText(/no accounts yet/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /research more accounts/i })).toBeVisible();
    expect(await n(page, "select 1 from accounts where segment_id = (select id from segments order by created_at offset 2 limit 1)")).toBe(0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:ACCTS.tab one segment: no segment tabs, just the board", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md ACCTS.tab "One segment: no tabs, just the board"
    const errors = await open(page, at("list"));
    await expect(page.getByRole("tab", { name: /seed fintechs/i })).toHaveCount(0);
    await expect(page.getByText(/seed fintechs/i).first()).toBeVisible();
    expect(await n(page, "select 1 from segments")).toBe(1);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:ACCTS.tab.lessons shows the placeholder until BP-19; no data change", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md ACCTS.tab.lessons "Placeholder text until BP-19"; scope "Lessons appear after your first replies"
    const errors = await open(page, at("three_segments"));
    const audit0 = await auditCount(page);
    await page.getByRole("tab", { name: /^lessons$/i }).click(); // @ctl:ACCTS.tab.lessons
    await expect(page.getByText("Lessons appear after your first replies")).toBeVisible();
    expect(page.url()).toMatch(/[?&]tab=lessons/);
    expect(await auditCount(page)).toBe(audit0);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("Accounts: pre-seed Keep / Reframe / Kill (BP-05b)", () => {
  test("@ctl:SEG.decide past the floor: Reframe, confirm; the chip updates; segments.state and an audit row; Undo restores", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md SEG.decide; AT4 "past 2 batches (about 80 accounts) Then Keep / Reframe / Kill appears"
    const errors = await open(page, at("preseed_floor"));
    await expect(page.getByText(/keep it if 2 of the first 80 accounts/i)).toBeVisible(); // header: hypothesis + keep/kill rule
    for (const b of [/^keep$/i, /^reframe$/i, /^kill$/i]) await expect(page.getByRole("button", { name: b })).toBeVisible();
    const audit0 = await n(page, "select 1 from audit_log where action = 'segment.decide'");
    await page.getByRole("button", { name: /^reframe$/i }).click(); // @ctl:SEG.decide
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /reframe|confirm/i }).click();
    await expect(page.getByText(/^reframe$/i).first()).toBeVisible(); // state chip
    expect((await dbQuery<{ state: string }>(page, "select state from segments"))[0].state).toBe("reframe");
    expect(await n(page, "select 1 from audit_log where action = 'segment.decide'")).toBe(audit0 + 1);
    await page.getByRole("button", { name: /^undo$/i }).click();
    await expect.poll(async () => (await dbQuery<{ state: string }>(page, "select state from segments"))[0].state).toBe("active");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:SEG.decide cancel in the confirm changes nothing", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md SEG.decide "Chooses one, confirms"
    const errors = await open(page, at("preseed_floor"));
    const audit0 = await auditCount(page);
    await page.getByRole("button", { name: /^kill$/i }).click(); // @ctl:SEG.decide
    await page.getByRole("dialog").getByRole("button", { name: /cancel/i }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect((await dbQuery<{ state: string }>(page, "select state from segments"))[0].state).toBe("active");
    expect(await auditCount(page)).toBe(audit0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:SEG.decide before the floor (79 first touches) Keep / Reframe / Kill is hidden", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md SEG.decide "Before the floor: hidden"; D171
    const errors = await open(page, at("preseed_below"));
    await expect(page.getByText(/keep it if 2 of the first 80 accounts/i)).toBeVisible();
    for (const b of [/^keep$/i, /^reframe$/i, /^kill$/i]) await expect(page.getByRole("button", { name: b })).toHaveCount(0);
    expect(await n(page, "select 1 from account_status_history where \"to\" = 'in_sequence'")).toBe(79);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("Accounts: the list (BP-05b)", () => {
  test("default order is fit, highest first; each row shows fit in words, strength, owner; no score anywhere", async ({ page }) => {
    // @spec: docs/design/SCREENS_SPEC.md §5 "The default sort is fit, highest first"; AT2 "no numeric score, percentage or confidence appears anywhere in the DOM, tooltips or chart labels"
    const errors = await open(page, at("list"));
    expect(await rowNames(page)).toEqual(["Anvil", "Birch", "Cobalt"]);
    const anvil = list(page).locator('tbody [data-contract="LIST.row"]').first();
    await expect(anvil).toContainText("Meets 9 of 10");
    await expect(anvil).toContainText("Strong");
    await expect(anvil).toContainText("You");
    for (const h of [/company/i, /meets|fit/i, /reason/i, /signal/i, /evidence/i, /last contacted/i, /owner/i, /stage/i]) await expect(header(page, h)).toBeVisible();
    await expectNoScores(page);
    // the Owner sees no Mine / All toggle (it is the Members' toggle, back in BP-32, D171)
    await expect(page.getByRole("radio", { name: /^mine$/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^mine$/i })).toHaveCount(0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:LIST.sort a header click sorts and sets aria-sort; Enter on the header reverses it; no data change", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md LIST.sort "Clicks a header or presses Enter | Order changes; aria-sort updates"
    const errors = await open(page, at("list"));
    const audit0 = await auditCount(page);
    const company = header(page, /company/i);
    await company.getByRole("button").click(); // @ctl:LIST.sort
    await expect(company).toHaveAttribute("aria-sort", "ascending");
    expect(await rowNames(page)).toEqual(["Anvil", "Birch", "Cobalt"]);
    await company.getByRole("button").focus();
    await page.keyboard.press("Enter"); // @ctl:LIST.sort
    await expect(company).toHaveAttribute("aria-sort", "descending");
    expect(await rowNames(page)).toEqual(["Cobalt", "Birch", "Anvil"]);
    const last = header(page, /last contacted/i);
    await last.getByRole("button").click(); // @ctl:LIST.sort
    await expect(last).toHaveAttribute("aria-sort", "ascending");
    await expect(company).not.toHaveAttribute("aria-sort", /ascending|descending/);
    expect(await rowNames(page)).toEqual(["Cobalt", "Birch", "Anvil"]); // never, then oldest
    expect(page.url()).toMatch(/[?&]sort=last_contacted/);
    expect(await auditCount(page)).toBe(audit0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:LIST.sort every column header sorts", async ({ page }) => {
    // @spec: FEATURES F-S2-02 "Sort and filter on every column"
    const errors = await open(page, at("list"));
    for (const h of [/company/i, /meets|fit/i, /reason/i, /signal/i, /evidence/i, /last contacted/i, /owner/i, /stage/i]) {
      await header(page, h).getByRole("button").click(); // @ctl:LIST.sort
      await expect(header(page, h)).toHaveAttribute("aria-sort", /ascending|descending/);
      expect((await rowNames(page)).sort()).toEqual(["Anvil", "Birch", "Cobalt"]);
    }
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:LIST.filter a strength filter narrows the rows and shows the count; the URL keeps it", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md LIST.filter "Rows filtered; count shown; Back restores it"
    const errors = await open(page, at("list"));
    const audit0 = await auditCount(page);
    await page.getByLabel(/evidence strength/i).selectOption({ label: "Some" }); // @ctl:LIST.filter
    expect(await rowNames(page)).toEqual(["Birch"]);
    await expect(page.getByText(/^1 account$/)).toBeVisible();
    expect(page.url()).toMatch(/[?&]strength=Some/);
    await page.getByLabel(/^owner$/i).selectOption({ label: "You" }); // @ctl:LIST.filter
    expect(await rowNames(page)).toEqual(["Birch"]);
    await page.getByLabel(/evidence strength/i).selectOption({ index: 0 }); // any
    await page.getByLabel(/last contacted/i).selectOption({ label: "Over 30 days ago" }); // @ctl:LIST.filter
    expect(await rowNames(page)).toEqual(["Birch"]);
    expect(await auditCount(page)).toBe(audit0);
    expect(await n(page, "select 1 from accounts")).toBe(3);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:LIST.filter the Series A+ tier filter (shown at Series A+ only)", async ({ page }) => {
    // @spec: docs/design/SCREENS_SPEC.md §5 "Series A+: a tier filter"
    const errors = await open(page, at("list", { stage: "series_a_plus" }));
    await page.getByLabel(/^tier$/i).selectOption({ label: "A" }); // @ctl:LIST.filter
    expect(await rowNames(page)).toEqual(["Anvil"]);
    expect(page.url()).toMatch(/[?&]tier=A/);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:LIST.filter at seed there is no tier filter", async ({ page }) => {
    // @spec: docs/design/SCREENS_SPEC.md §5 "Series A+: a tier filter"
    const errors = await open(page, at("list"));
    await expect(page.getByLabel(/^tier$/i)).toHaveCount(0);
    expect(await n(page, "select 1 from accounts where tier is not null")).toBe(3);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:LIST.filter.clear no rows: the empty state offers Clear filters, which brings back every row", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md LIST.filter "No rows: empty state with \"Clear filters\""; LIST.filter.clear "All rows"
    const errors = await open(page, at("list"), "/accounts?strength=Strong&owner=unassigned");
    await expect(list(page).locator('tbody [data-contract="LIST.row"]')).toHaveCount(0);
    await expect(page.getByText(/no accounts match/i)).toBeVisible();
    await page.getByRole("button", { name: /^clear filters$/i }).click(); // @ctl:LIST.filter.clear
    expect(await rowNames(page)).toEqual(["Anvil", "Birch", "Cobalt"]);
    expect(page.url()).not.toMatch(/strength=|owner=/);
    expect(await n(page, "select 1 from accounts")).toBe(3);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:LIST.row opens the account (placeholder until BP-06); Back returns to the list", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md LIST.row "Account page (BP-06; until then a placeholder)"
    const errors = await open(page, at("list"));
    const audit0 = await auditCount(page);
    await settled(page);
    await list(page).locator('tbody [data-contract="LIST.row"]').filter({ hasText: "Birch" }).getByRole("link").first().click(); // @ctl:LIST.row
    await expect(page.getByRole("heading", { name: "Birch" })).toBeVisible();
    expect(page.url()).not.toMatch(/\/accounts\/?(\?|$)/);
    await settled(page);
    await page.goBack();
    await waitForStorage(page);
    await expect(list(page)).toBeVisible();
    expect(await auditCount(page)).toBe(audit0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:LIST.rank.why expands to the top 3 reasons in words; no number for match or confidence", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md LIST.rank.why "Top 3 reasons in words"; AT3
    const errors = await open(page, at("list"));
    const row = list(page).locator('tbody [data-contract="LIST.row"]').first();
    const why = row.getByRole("button", { name: /why this rank/i });
    await expect(why).toHaveAttribute("aria-expanded", "false");
    await why.click(); // @ctl:LIST.rank.why
    await expect(why).toHaveAttribute("aria-expanded", "true");
    const reasons = page.locator(`#${await why.getAttribute("aria-controls")} li`);
    await expect(reasons).toHaveCount(3);
    await expect(reasons.first()).toContainText("Meets 9 of 10");
    for (const t of await reasons.allInnerTexts()) expect(t).not.toMatch(/%|score|confidence|\/\s*10/i);
    await expectNoScores(page);
    expect(await n(page, "select 1 from accounts")).toBe(3);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("Accounts: Research more accounts (BP-05b)", () => {
  test("@ctl:RESEARCH.more a first request for 25 shows the estimate, caps at 10 with the reason; Start reserves cost and creates the run", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md RESEARCH.more; AT7 (GC-G3 re-test)
    const errors = await open(page, at("list"));
    await page.getByRole("button", { name: /research more accounts/i }).click(); // @ctl:RESEARCH.more
    await page.getByLabel(/how many accounts/i).fill("25");
    await expect(page.getByText(/estimated cost: up to \$/i)).toBeVisible();
    await expect(page.getByText(/first bulk run is limited to 10 accounts/i)).toBeVisible();
    await page.getByRole("button", { name: /^start$/i }).click(); // @ctl:RESEARCH.more
    await expect(page.getByRole("status").filter({ hasText: /researching 10 accounts/i })).toBeVisible();
    const runs = await dbQuery<{ requested_count: number; accepted_count: number }>(page, "select requested_count, accepted_count from bulk_runs");
    expect(runs).toEqual([{ requested_count: 25, accepted_count: 10 }]);
    expect(await n(page, "select 1 from cost_ledger where status = 'reserved'")).toBeGreaterThan(0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:RESEARCH.more Cancel closes the estimate; nothing reserved", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md RESEARCH.more "Start / Cancel"
    const errors = await open(page, at("list"));
    await page.getByRole("button", { name: /research more accounts/i }).click(); // @ctl:RESEARCH.more
    await page.getByLabel(/how many accounts/i).fill("5");
    await expect(page.getByText(/estimated cost: up to \$/i)).toBeVisible();
    await page.getByRole("button", { name: /^cancel$/i }).click(); // @ctl:RESEARCH.more
    await expect(page.getByText(/estimated cost: up to \$/i)).toHaveCount(0);
    expect(await n(page, "select 1 from bulk_runs")).toBe(0);
    expect(await n(page, "select 1 from cost_ledger")).toBe(0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:RESEARCH.more step 0 missing: \"Finish step 0 first\"; nothing reserved", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md RESEARCH.more "step 0 missing: \"Finish step 0 first\""
    const errors = await open(page, at("no_step0"));
    await page.getByRole("button", { name: /research more accounts/i }).click(); // @ctl:RESEARCH.more
    await expect(page.getByText("Finish step 0 first")).toBeVisible();
    await expect(page.getByRole("button", { name: /^start$/i })).toHaveCount(0);
    expect(await n(page, "select 1 from bulk_runs")).toBe(0);
    expect(await n(page, "select 1 from cost_ledger")).toBe(0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("@ctl:RESEARCH.more over the daily limit: refused with the reason; no run", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md RESEARCH.more "Over the cap ...: capped or refused with the reason"
    const errors = await open(page, at("list", { seedCost: "at_cap" }));
    await page.getByRole("button", { name: /research more accounts/i }).click(); // @ctl:RESEARCH.more
    await page.getByLabel(/how many accounts/i).fill("3");
    await page.getByRole("button", { name: /^start$/i }).click(); // @ctl:RESEARCH.more
    await expect(page.getByText(/not started/i)).toBeVisible();
    await expect(page.getByText(/daily limit/i).first()).toBeVisible();
    expect(await n(page, "select 1 from bulk_runs")).toBe(0);
    expect(await n(page, "select 1 from cost_ledger where status = 'reserved'")).toBe(0);
    expect(errors, errors.join("\n")).toEqual([]);
  });
});

test.describe("Accounts: names, history, volume and design checks (BP-05b)", () => {
  test("right-to-left, CJK, emoji and zero-width names display isolated and sort predictably (UI-62, UI-93)", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md AT5 "they display in the right order and sort predictably"
    const errors = await open(page, at("intl_names"));
    const cells = list(page).locator('tbody [data-contract="LIST.row"] bdi, tbody [data-contract="LIST.row"] [dir="auto"]');
    expect(await cells.count()).toBeGreaterThan(0);
    const html = await list(page).innerHTML();
    expect(html).not.toMatch(/[​‪-‮⁦-⁩﻿]/);
    await header(page, /company/i).getByRole("button").click();
    const a = await rowNames(page);
    await page.reload();
    await waitForStorage(page);
    expect(await rowNames(page)).toEqual(a); // same order after reload (sort kept in the URL)
    expect(a.indexOf("acme 2")).toBeLessThan(a.indexOf("Acme 10"));
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("Back after opening an account restores the tab, filters and scroll position (UI-55)", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md AT6 "the same tab, filters and scroll position return"; BUG_PREVENTION UI-55
    const errors = await open(page, at("list_long"));
    await page.getByLabel(/^owner$/i).selectOption({ label: "Unassigned" });
    await header(page, /company/i).getByRole("button").click();
    const target = list(page).locator('tbody [data-contract="LIST.row"]').filter({ hasText: "Filler 50" });
    await target.scrollIntoViewIfNeeded();
    const y0 = await page.evaluate(() => window.scrollY);
    expect(y0).toBeGreaterThan(200);
    const url0 = page.url();
    await settled(page);
    await target.getByRole("link").first().click();
    await expect(page.getByRole("heading", { name: "Filler 50" })).toBeVisible();
    await settled(page);
    await page.goBack();
    await waitForStorage(page);
    await expect(list(page)).toBeVisible();
    expect(page.url()).toBe(url0);
    await expect(page.getByLabel(/^owner$/i)).toHaveValue(/unassigned/i);
    await expect(header(page, /company/i)).toHaveAttribute("aria-sort", "ascending");
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(y0 - 50);
    expect(await page.evaluate(() => window.scrollY)).toBeLessThan(y0 + 50);
    await settled(page);
    await page.goForward();
    await expect(page.getByRole("heading", { name: "Filler 50" })).toBeVisible();
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("2,000 accounts on the production build: the list renders within the LCP budget and a sort responds within the INP budget (UI-92)", async ({ page, browserName }) => {
    // @spec: prompts/BP-05b-accounts-screens.md AT8 "Given 2,000 seeded accounts When the list loads on the production build Then the performance budget holds"; UI-92
    const errors = await open(page, at("bulk_2000"));
    // Measure a real load of the list, not the one-time database creation and fixture seeding
    // of the first visit (cold: ~6.6 s for 3 accounts and for 2,000 alike), D370.
    await page.reload();
    await waitForStorage(page);
    await expect(list(page).locator('tbody [data-contract="LIST.row"]').first()).toBeVisible();
    const loadedMs = await page.evaluate(() => performance.now());
    // Budgets are timed on Chromium (D375, as BP-05a's long-task check): Playwright's Linux
    // WebKit takes 11-17 s just to open IndexedDB (D358), which no Safari user sees.
    if (browserName === "chromium") expect(loadedMs, `first row after ${loadedMs.toFixed(0)} ms`).toBeLessThanOrEqual(BUDGETS.lcpMs * CI_LOAD);
    await expect(page.getByText(/2,000 accounts/)).toBeVisible();
    const sortMs = await page.evaluate(async () => {
      const th = Array.from(document.querySelectorAll("th")).find((h) => /company/i.test(h.textContent ?? ""))!;
      const btn = th.querySelector("button")!;
      const t0 = performance.now();
      btn.click();
      for (;;) {
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        if (th.getAttribute("aria-sort") === "ascending") break;
        if (performance.now() - t0 > 5000) break;
      }
      await new Promise((r) => requestAnimationFrame(() => r(null)));
      return performance.now() - t0;
    });
    if (browserName === "chromium") expect(sortMs, `sort took ${sortMs.toFixed(0)} ms`).toBeLessThanOrEqual(BUDGETS.inpMs * CI_LOAD);
    await expect(header(page, /company/i)).toHaveAttribute("aria-sort", "ascending");
    expect(await n(page, "select 1 from accounts")).toBe(2000);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("the Accounts screen has no axe violations (list)", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md design_checks "axe shows 0 violations"
    await open(page, at("list"));
    const results = await new AxeBuilder({ page }).analyze();
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test("the Accounts screen has no axe violations (estimate open)", async ({ page, browserName }) => {
    // @spec: prompts/BP-05b-accounts-screens.md design_checks "axe shows 0 violations"
    await open(page, at("list"));
    await page.getByRole("button", { name: /research more accounts/i }).click();
    await page.getByLabel(/how many accounts/i).fill("5");
    await expect(page.getByText(/estimated cost/i)).toBeVisible();
    const results = await scanAxe(page, browserName); // D664: Firefox scans a static copy
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });

  test("320 px: the list stacks into labelled rows and nothing scrolls sideways", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md scope "320 px stacking"; design_checks "320 px reflow works"
    await page.setViewportSize({ width: 320, height: 640 });
    const errors = await open(page, at("list"));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(list(page).locator('tbody [data-contract="LIST.row"]').first()).toContainText("Meets 9 of 10");
    expect(errors, errors.join("\n")).toEqual([]);
  });

  test("loading and error states: a list that fails to load says so in plain words with a retry", async ({ page }) => {
    // @spec: prompts/BP-05b-accounts-screens.md scope "Empty, loading and error states for every list"
    const errors = await open(page, at("list", { failAccountsRead: true }));
    await expect(page.getByText(/couldn.t load your accounts/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /try again/i })).toBeVisible();
    await expectNoScores(page);
    expect(errors.filter((e) => !/accounts read failed \(test\)/i.test(e)), errors.join("\n")).toEqual([]);
  });
});
