import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { gotoApp, dbQuery, waitForStorage, waitForToday, withoutAxeFontFetch, type E2EConfig, scanAxe } from "./_support";

// BP-11 tests-first (tests-ahead draft, D441): setup steps 6 (Inbox), 8 (Sending health) and
// 9 (Legal), the setup tracker, the manual path on Today, and the region question. Every
// control asserts the screen AND the browser database (BR-2).
// Controls: INBOX.manual, MANUAL.copy, MANUAL.mark_sent, MANUAL.replied, HEALTH.recheck,
// HEALTH.testmail, HEALTH.share, LEGAL.save, TRACKER.item, REGION.ask.
//
// E2E config the app must honour (never in production; the shapes mirror tests/support/outreach.ts):
//   setupAt: "inbox" | "health" | "legal"   open setup at that step (earlier steps done)
//   setup: "complete"                         (BP-04b) setup finished
//   sendMode: "manual" | "gmail"              the inbox choice already made
//   legalIdentity: true                       a complete legal_identity row exists
//   outreach: OutreachSeed[]                  accounts, people and approved sequences, steps at the given statuses
//   manualSentYesterday: number               that many steps marked sent yesterday, so today's "Any replies?" check is open
//   dns: "pass" | "two_spf" | "doh_down"      the in-browser DNS-over-HTTPS fake's zone for the founder's domain
//   testMessage: "signed" | "unsigned"        what the founder's test email shows (DKIM-Signature present or not)
//   clipboard: "blocked"                      the clipboard write rejects (UI-57)
//   email: "founder@acme.example"             (BP-01b) the signed-in address, on a custom domain

type Step = { status?: string; subject?: string; body?: string; dayOffset?: number };
type Cfg = E2EConfig & {
  setupAt?: "inbox" | "health" | "legal";
  setup?: "complete";
  sendMode?: "manual" | "gmail";
  legalIdentity?: boolean;
  outreach?: Array<{ company?: string; people?: Array<{ name?: string; email?: string; region?: string }>; steps?: Step[]; approve?: boolean }>;
  manualSentYesterday?: number;
  dns?: "pass" | "two_spf" | "doh_down";
  testMessage?: "signed" | "unsigned";
  clipboard?: "blocked";
  gmailConnected?: boolean;
};
const go = (page: Page, path: string, cfg: Cfg) => gotoApp(page, path, cfg as E2EConfig);
const base: Cfg = { autoSignedIn: true, email: "founder@acme.example" };
const manualDue: Cfg = {
  ...base,
  setup: "complete",
  sendMode: "manual",
  legalIdentity: true,
  outreach: [{ company: "Acme", people: [{ name: "Dana Reyes", email: "dana@example.com", region: "us" }], steps: [{ status: "to_paste", subject: "Quick question" }, { dayOffset: 4 }], approve: true }],
};
const auditN = async (page: Page, action: string) =>
  (await dbQuery<{ n: number }>(page, "select count(*)::int as n from audit_log where action = $1", [action]))[0].n;

test.describe("Setup step 6: Inbox (BP-11, F-S4-01)", () => {
  test("@ctl:INBOX.manual choosing Copy and send yourself explains the manual path and stores send mode manual", async ({ page }) => {
    // @spec: prompts/BP-11 INBOX.manual "Manual path explained; tracker shows the daily check · Send mode = manual; audit row"
    const clean = await go(page, "/setup", { ...base, setupAt: "inbox" });
    await waitForStorage(page);
    await page.locator("[data-contract='INBOX.manual']").click(); // @ctl:INBOX.manual
    await expect(page.getByText(/your unsubscribe link works instantly/i)).toBeVisible();
    await expect(page.getByText(/any replies/i).first()).toBeVisible();
    expect((await dbQuery<{ m: string }>(page, "select send_mode as m from workspaces"))[0].m).toBe("manual");
    expect(await auditN(page, "inbox.mode")).toBe(1);
    // Testing mode and Google Cloud steps are never shown.
    await expect(page.getByText(/google cloud|testing mode/i)).toHaveCount(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Manual path on Today (BP-11, F-S4-01, GC-D7)", () => {
  test("@ctl:MANUAL.copy Copy email shows Copied and Open your email app; the step moves to pasted", async ({ page, context, browserName }) => {
    // @spec: prompts/BP-11 MANUAL.copy "\"Copied\" and \"Open your email app\"; selectable text shown · Step to_paste → pasted; audit row"
    if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const clean = await go(page, "/", manualDue);
    await waitForToday(page); // D230/D232
    await page.locator("[data-contract='MANUAL.copy']").first().click(); // @ctl:MANUAL.copy
    await expect(page.getByText(/^copied/i).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /open your email app/i })).toBeVisible();
    await expect(page.getByText(/reply stop or click unsubscribe/i)).toBeVisible();
    const steps = await dbQuery<{ status: string }>(page, "select status from sequence_steps order by step_no");
    expect(steps[0].status).toBe("pasted");
    expect(await auditN(page, "manual.copy")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:MANUAL.copy with the clipboard blocked, the text stays selectable with \"Copy failed, select and copy\" (UI-57)", async ({ page }) => {
    // @spec: prompts/BP-11 MANUAL.copy "Clipboard blocked: selectable text with \"Copy failed, select and copy\""
    const clean = await go(page, "/", { ...manualDue, clipboard: "blocked" });
    await waitForStorage(page);
    await page.locator("[data-contract='MANUAL.copy']").first().click(); // @ctl:MANUAL.copy
    await expect(page.getByText("Copy failed, select and copy")).toBeVisible();
    await expect(page.getByRole("status").or(page.getByRole("alert")).filter({ hasText: /copy failed/i })).toHaveCount(1);
    await expect(page.getByText(/reply stop or click unsubscribe/i)).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  // D283: it showed at once and then moved down about 200 px while the parts above loaded, so an
  // early click missed it (WebKit, main run 52901118418).
  test("the copy button shows only once it has stopped moving", async ({ page }) => {
    await go(page, "/", manualDue);
    const copy = page.locator("[data-contract='MANUAL.copy']").first();
    const top = () => copy.evaluate((el) => Math.round(el.getBoundingClientRect().top + window.scrollY));
    await expect(copy).toBeVisible({ timeout: 45_000 });
    const shown = await top();
    await waitForToday(page);
    await expect(page.locator("[data-contract='TIP.source']")).toBeVisible(); // the last part above it
    expect(await top()).toBe(shown);
  });

  test("@ctl:MANUAL.copy is disabled with the reason while yesterday's \"Any replies?\" check is unanswered", async ({ page }) => {
    // @spec: prompts/BP-11 MANUAL.copy "check unanswered: disabled with the reason"; GC-D7
    const clean = await go(page, "/", { ...manualDue, manualSentYesterday: 1 });
    await waitForStorage(page);
    const copy = page.locator("[data-contract='MANUAL.copy']").first(); // @ctl:MANUAL.copy
    await expect(copy).toBeDisabled();
    await expect(page.getByText(/any replies to these/i).first()).toBeVisible();
    const steps = await dbQuery<{ n: number }>(page, "select count(*)::int as n from sequence_steps where status = 'to_paste'");
    expect(steps[0].n).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:MANUAL.mark_sent Mark sent shows Sent with today's count and stores the time", async ({ page }) => {
    // @spec: prompts/BP-11 MANUAL.mark_sent "Item shows Sent; \"today x of cap\" · Step pasted → marked_sent with time; audit row"
    const cfg: Cfg = { ...manualDue, outreach: [{ ...manualDue.outreach![0], steps: [{ status: "pasted", subject: "Quick question" }, { dayOffset: 4 }] }] };
    const clean = await go(page, "/", cfg);
    await waitForStorage(page);
    await page.locator("[data-contract='MANUAL.mark_sent']").first().click(); // @ctl:MANUAL.mark_sent
    await expect(page.getByText(/^sent\b/i).first()).toBeVisible();
    await expect(page.getByText(/today 1 of \d+/i)).toBeVisible();
    const rows = await dbQuery<{ status: string; sent: string | null }>(page, "select status, sent_at::text as sent from sequence_steps order by step_no");
    expect(rows[0].status).toBe("marked_sent");
    expect(rows[0].sent).not.toBeNull();
    expect(await auditN(page, "manual.mark_sent")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:MANUAL.replied pasting their reply stores it and stops the account; an empty paste is refused", async ({ page }) => {
    // @spec: prompts/BP-11 MANUAL.replied "Reply shown; account stopped · replies row source = manual; unsent steps cancelled; audit row · Empty paste"
    const cfg: Cfg = { ...manualDue, outreach: [{ ...manualDue.outreach![0], steps: [{ status: "marked_sent", subject: "Quick question" }, { dayOffset: 4 }] }] };
    const clean = await go(page, "/", cfg);
    await waitForStorage(page);
    await page.locator("[data-contract='MANUAL.replied']").first().click(); // @ctl:MANUAL.replied
    const box = page.getByRole("textbox", { name: /their reply/i });
    await page.getByRole("button", { name: /^save/i }).click();
    await expect(page.getByText("Paste their reply so we can read it")).toBeVisible();
    expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from replies"))[0].n).toBe(0);
    await box.fill("Thanks, can we talk Thursday?");
    await page.getByRole("button", { name: /^save/i }).click();
    await expect(page.getByText("Thanks, can we talk Thursday?")).toBeVisible();
    const replies = await dbQuery<{ source: string }>(page, "select source from replies");
    expect(replies).toEqual([{ source: "manual" }]);
    const steps = await dbQuery<{ status: string }>(page, "select status from sequence_steps order by step_no");
    expect(steps.map((s) => s.status)).toEqual(["marked_sent", "cancelled"]);
    expect(await auditN(page, "manual.replied")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Setup step 8: Sending health (BP-11, F-S4-07)", () => {
  test("@ctl:HEALTH.recheck Check again shows a plain verdict per record and stores it", async ({ page }) => {
    // @spec: prompts/BP-11 HEALTH.recheck "Plain verdict per record · sending_domains spf/dkim/dmarc updated"
    const clean = await go(page, "/setup", { ...base, setupAt: "health", sendMode: "gmail", gmailConnected: true, dns: "two_spf", testMessage: "signed" });
    await waitForStorage(page);
    await page.locator("[data-contract='HEALTH.recheck']").click(); // @ctl:HEALTH.recheck
    await expect(page.getByText("Needs 1 fix")).toBeVisible();
    await expect(page.getByText(/SPF/).first()).toBeVisible();
    const rows = await dbQuery<{ spf: string; dkim: string; dmarc: string }>(page, "select spf, dkim, dmarc from sending_domains where domain = 'acme.example'");
    expect(rows).toEqual([{ spf: "fail", dkim: "pass", dmarc: "pass" }]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:HEALTH.recheck a DNS failure says Couldn't check right now and never shows a pass", async ({ page }) => {
    // @spec: prompts/BP-11 HEALTH.recheck "DNS lookup fails: \"Couldn't check right now, try again\" (never a pass)"
    const clean = await go(page, "/setup", { ...base, setupAt: "health", sendMode: "gmail", gmailConnected: true, dns: "doh_down" });
    await waitForStorage(page);
    await page.locator("[data-contract='HEALTH.recheck']").click(); // @ctl:HEALTH.recheck
    await expect(page.getByText(/couldn.t check right now, try again/i)).toBeVisible();
    await expect(page.getByText("Your email passes")).toHaveCount(0);
    const rows = await dbQuery<{ spf: string }>(page, "select spf from sending_domains");
    expect(rows.every((r) => r.spf !== "pass")).toBe(true);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:HEALTH.testmail Send a test to myself goes to the founder only, then shows the signing verdict", async ({ page }) => {
    // @spec: prompts/BP-11 HEALTH.testmail "\"Test sent — checking signature…\" then the DKIM verdict · Test message to the founder's own address; audit row"
    const clean = await go(page, "/setup", { ...base, setupAt: "health", sendMode: "gmail", gmailConnected: true, dns: "pass", testMessage: "unsigned" });
    await waitForStorage(page);
    await page.locator("[data-contract='HEALTH.testmail']").click(); // @ctl:HEALTH.testmail
    await expect(page.getByText(/test sent/i)).toBeVisible();
    await expect(page.getByText(/couldn.t confirm signing/i)).toBeVisible({ timeout: 15000 });
    expect(await auditN(page, "health.testmail")).toBe(1);
    const sends = await dbQuery<{ recipient: string }>(page, "select recipient from sends");
    expect(sends.every((s) => s.recipient === "founder@acme.example")).toBe(true);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:HEALTH.share Send these steps shows copyable steps naming the domain and changes no data", async ({ page }) => {
    // @spec: prompts/BP-11 HEALTH.share "Copyable steps · None"
    const clean = await go(page, "/setup", { ...base, setupAt: "health", sendMode: "gmail", gmailConnected: true, dns: "two_spf", testMessage: "signed" });
    await waitForStorage(page);
    await page.locator("[data-contract='HEALTH.recheck']").click(); // @ctl:HEALTH.recheck
    await expect(page.getByText("Needs 1 fix")).toBeVisible();
    const before = await dbQuery<{ v: string }>(page, "select value as v from app_meta where name = 'change_counter'");
    await page.locator("[data-contract='HEALTH.share']").click(); // @ctl:HEALTH.share
    const steps = page.getByRole("textbox", { name: /steps/i }).or(page.getByRole("region", { name: /steps/i }));
    await expect(steps.first()).toContainText(/acme\.example/);
    await expect(steps.first()).toContainText(/SPF/);
    const after = await dbQuery<{ v: string }>(page, "select value as v from app_meta where name = 'change_counter'");
    expect(after[0].v).toBe(before[0].v);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("a personal gmail.com sender sees N/A for the DNS checks", async ({ page }) => {
    // @spec: prompts/BP-11 acceptance 7 "Given a gmail.com sender Then DNS checks show N/A"
    const clean = await go(page, "/setup", { ...base, email: "alicia.founder@gmail.com", setupAt: "health", sendMode: "gmail", gmailConnected: true });
    await waitForStorage(page);
    await expect(page.getByText(/N\/A/).first()).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Setup step 9: Legal, and the tracker (BP-11, F-S4-08, GC-F2)", () => {
  test("@ctl:LEGAL.save a missing field is named next to it; a complete form saves and the tracker item turns done", async ({ page }) => {
    // @spec: prompts/BP-11 LEGAL.save "Tracker item done · legal_identity row; audit row · Missing field: message tied to it"
    const clean = await go(page, "/setup", { ...base, setupAt: "legal" });
    await waitForStorage(page);
    await page.getByLabel(/legal (name|entity)|company name/i).fill("Lane Labs, Inc.");
    await page.getByLabel(/privacy/i).fill("https://docs.getonlane.com/privacy");
    await page.locator("[data-contract='LEGAL.save']").click(); // @ctl:LEGAL.save
    const address = page.getByLabel(/postal address/i);
    await expect(address).toHaveAttribute("aria-invalid", "true");
    const describedBy = await address.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    await expect(page.locator(`#${describedBy!.split(" ")[0]}`)).toContainText(/address/i);
    expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from legal_identity"))[0].n).toBe(0);
    await address.fill("100 Market St, San Francisco, CA 94105");
    await page.locator("[data-contract='LEGAL.save']").click(); // @ctl:LEGAL.save
    await expect(page.locator("[data-contract='TRACKER.item'][data-key='identity']")).toHaveAttribute("data-done", "true");
    const rows = await dbQuery<{ e: string; a: string; m: number }>(page, "select legal_entity as e, postal_address as a, retention_months as m from legal_identity");
    expect(rows).toEqual([{ e: "Lane Labs, Inc.", a: "100 Market St, San Francisco, CA 94105", m: 12 }]);
    expect(await auditN(page, "legal.save")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:TRACKER.item each tracker item's fix link opens its step and changes no data", async ({ page }) => {
    // @spec: prompts/BP-11 TRACKER.item "Goes to that step · None"
    const clean = await go(page, "/setup", { ...base, setupAt: "legal" });
    await waitForStorage(page);
    const item = page.locator("[data-contract='TRACKER.item'][data-key='identity']");
    await expect(item).toHaveAttribute("data-done", "false");
    const before = await dbQuery<{ v: string }>(page, "select value as v from app_meta where name = 'change_counter'");
    await item.click(); // @ctl:TRACKER.item
    await expect(page.getByLabel(/postal address/i)).toBeVisible();
    const domain = page.locator("[data-contract='TRACKER.item'][data-key='domain']");
    await domain.click(); // @ctl:TRACKER.item
    await expect(page.locator("[data-contract='HEALTH.recheck']")).toBeVisible();
    const after = await dbQuery<{ v: string }>(page, "select value as v from app_meta where name = 'change_counter'");
    expect(after[0].v).toBe(before[0].v);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Region question (BP-11, F-S4-09, GC-F3)", () => {
  test("@ctl:REGION.ask \"Where is Dana Reyes?\" answered US stores region with source owner and closes the question", async ({ page }) => {
    // @spec: prompts/BP-11 REGION.ask "Question closes; send can proceed if the gate allows · people.region with source = owner; audit row"
    const cfg: Cfg = { ...manualDue, outreach: [{ ...manualDue.outreach![0], people: [{ name: "Dana Reyes", email: "dana@example.com", region: "unknown" }] }] };
    const clean = await go(page, "/", cfg);
    await waitForStorage(page);
    const q = page.getByRole("region", { name: "Where is Dana Reyes?" });
    await expect(q).toBeVisible();
    for (const label of ["US", "UK", "EU", "Canada", "Other"]) await expect(q.getByRole("button", { name: label, exact: true })).toBeVisible();
    await q.locator("[data-contract='REGION.ask']", { hasText: "US" }).click(); // @ctl:REGION.ask
    await expect(q).toHaveCount(0);
    const p = await dbQuery<{ region: string; src: string }>(page, "select region, region_source as src from people");
    expect(p).toEqual([{ region: "us", src: "owner" }]);
    expect(await auditN(page, "region.set")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("BP-11 accessibility", () => {
  for (const [name, path, cfg] of [
    ["inbox step", "/setup", { ...base, setupAt: "inbox" }],
    ["sending health step", "/setup", { ...base, setupAt: "health", sendMode: "gmail", gmailConnected: true, dns: "pass", testMessage: "signed" }],
    ["legal step", "/setup", { ...base, setupAt: "legal" }],
    ["manual items on Today", "/", manualDue],
  ] as Array<[string, string, Cfg]>) {
    test(`${name}: axe finds 0 violations and the page reflows at 320 px`, async ({ page, browserName }) => {
      // @spec: prompts/BP-11 design_checks "axe shows 0 violations; keyboard path works; 320 px reflow works"
      await page.setViewportSize({ width: 320, height: 800 });
      const clean = await go(page, path, cfg);
      await waitForStorage(page);
      // D283: the card is unseen until it has stopped moving, and axe skips what is unseen.
      if (path === "/") await expect(page.locator("[data-contract='MANUAL.copy']").first()).toBeVisible();
      const results = await scanAxe(page, browserName);
      expect(results.violations.map((v) => v.id)).toEqual([]);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      expect(overflow).toBe(false);
      // D444: axe's own Google Fonts fetch is refused by our CSP; that is the test tool, not the app (D368).
      const errors = withoutAxeFontFetch(clean.errors);
      expect(errors, errors.join("\n")).toEqual([]);
    });
  }

  // D282: the tip changes every day, and only some days' source names were too wide for a phone.
  test("every day's tip fits at 320 px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await go(page, "/", manualDue);
    await waitForStorage(page);
    const source = page.locator("[data-contract='TIP.source']");
    await expect(source).toBeVisible();
    const tips = JSON.parse(readFileSync("src/lib/tips/library.data.json", "utf8")) as { sourceLabel: string; date: string; hidden: boolean }[];
    const labels = [...new Set(tips.filter((t) => !t.hidden).map((t) => `${t.sourceLabel} · ${t.date.slice(0, 7)}`))];
    const tooWide = await source.evaluate((el, all) => {
      const root = document.documentElement;
      return all.filter((label) => {
        el.textContent = label;
        return root.scrollWidth > root.clientWidth;
      });
    }, labels);
    expect(tooWide).toEqual([]);
  });
});
