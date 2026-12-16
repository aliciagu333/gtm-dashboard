import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-13: the suppression list (Settings → Do-not-contact: SUPP.add, SUPP.import, SUPP.export),
// the manual path's daily check on Today (MANUAL.check), the health pause and Owner resume
// (Settings → Sending health: HEALTH.resume) and the hard-bounce suggestion on the account
// (BOUNCE.suggest). The e2e config `seedBp13` asks the in-browser fakes to seed the state each
// row needs (builder adds it next to BP-08's seedDeck). Each row asserts the screen AND the
// database (BR-2). Nothing here sends: the fake Gmail never receives a prospect email.

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
type Seed = {
  manualSent?: number; // items sent by hand earlier today, on one account, plus one to_paste item
  healthPause?: boolean; // the founder's mailbox paused by the health guard (bounce > 2%)
  hardBounce?: { otherContact: boolean }; // a hard-bounced contact; optionally a colleague at the account
  suppressed?: Array<{ name: string; email: string }>; // people already on the opt-out list
};
const open = async (page: Page, path: string, seedBp13: Seed = {}) => {
  const clean = await gotoApp(page, path, { ...signedIn, seedBp13 } as never);
  await waitForStorage(page);
  return clean;
};
const n = async (page: Page, sql: string) => (await dbQuery<{ n: number }>(page, `select count(*)::int as n from (${sql}) q`))[0].n;

test.describe("Settings → Do-not-contact (BP-13, F-S4-06)", () => {
  test("@ctl:SUPP.add adds an email: listed, suppressed, audited; adding again says it is already listed", async ({ page }) => {
    const clean = await open(page, "/settings");
    const audit0 = await n(page, "select 1 from audit_log");
    await page.getByLabel(/person, email or domain/i).fill("jo@acme.example");
    await page.locator("[data-contract='SUPP.add']").click(); // @ctl:SUPP.add
    await expect(page.getByRole("list", { name: /opt-out/i }).getByText("jo@acme.example")).toBeVisible();
    expect(await n(page, "select 1 from suppression_global")).toBe(1);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    await page.getByLabel(/person, email or domain/i).fill("JO@acme.example ");
    await page.locator("[data-contract='SUPP.add']").click();
    await expect(page.getByText(/already (on the list|listed)/i)).toBeVisible();
    expect(await n(page, "select 1 from suppression_global")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SUPP.import previews accepted and rejected rows with reasons, then adds only the good rows", async ({ page }) => {
    const clean = await open(page, "/settings");
    await page.locator("[data-contract='SUPP.import']").click(); // @ctl:SUPP.import
    await page.locator("input[type='file']").setInputFiles({
      name: "dnc.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("email\njo@acme.example\nsam@acme.example\nnot-an-email\n=HYPERLINK(\"http://x\")\n"),
    });
    await expect(page.getByText(/2 accepted/i)).toBeVisible();
    await expect(page.getByText(/2 rejected/i)).toBeVisible();
    await expect(page.getByText("=HYPERLINK(\"http://x\")")).toBeVisible(); // shown as text, never evaluated
    expect(await n(page, "select 1 from suppression_global")).toBe(0); // preview writes nothing
    await page.getByRole("button", { name: /^confirm/i }).click();
    await expect(page.getByText(/2 added/i)).toBeVisible();
    expect(await n(page, "select 1 from suppression_global where reason = 'import'")).toBe(2);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SUPP.export downloads a safe CSV and writes an audit row", async ({ page }) => {
    const clean = await open(page, "/settings", { suppressed: [{ name: "=cmd|' /C calc'!A0", email: "x@evil.example" }, { name: "Dana Reyes", email: "dana@brightwell.example.com" }] });
    const audit0 = await n(page, "select 1 from audit_log");
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("[data-contract='SUPP.export']").click()]); // @ctl:SUPP.export
    const path = await download.path();
    const csv = readFileSync(path, "utf8");
    expect(csv).toContain("dana@brightwell.example.com");
    for (const cell of csv.split(/\r?\n/).flatMap((l) => l.split(","))) expect(cell.replace(/^"/, "")).not.toMatch(/^[=+\-@]/);
    expect(await n(page, "select 1 from audit_log")).toBe(audit0 + 1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Today → manual path daily check (BP-13, GC-D7)", () => {
  test("@ctl:MANUAL.check unanswered check shows first and disables Copy; No closes it and re-enables Copy", async ({ page }) => {
    const clean = await open(page, "/", { manualSent: 3 });
    const check = page.getByRole("region", { name: /did anyone reply or ask you to stop/i });
    await expect(check).toBeVisible();
    await expect(page.locator("[data-contract='MANUAL.copy']").first()).toBeDisabled();
    const items = check.locator("[data-contract='MANUAL.check']");
    await expect(items).toHaveCount(3);
    for (let i = 0; i < 3; i++) await items.first().getByRole("button", { name: /^no$/i }).click(); // @ctl:MANUAL.check
    await expect(check).toHaveCount(0);
    await expect(page.locator("[data-contract='MANUAL.copy']").first()).toBeEnabled();
    expect(await n(page, "select 1 from reply_checks where answered_at is null")).toBe(0);
    expect(await n(page, "select 1 from reply_checks where answered_at is not null")).toBe(3);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:MANUAL.check 'Yes, paste it' with a STOP captures the reply and suppresses the person", async ({ page }) => {
    const clean = await open(page, "/", { manualSent: 1 });
    const item = page.locator("[data-contract='MANUAL.check']").first();
    await item.getByRole("button", { name: /yes, paste it/i }).click(); // @ctl:MANUAL.check
    await item.getByRole("textbox").fill("Please stop emailing me.");
    await item.getByRole("button", { name: /save/i }).click();
    await expect(page.getByText(/opted out|won't be contacted again/i).first()).toBeVisible();
    expect(await n(page, "select 1 from replies")).toBe(1);
    expect(await n(page, "select 1 from suppression_global")).toBe(1);
    expect(await n(page, "select 1 from sequence_steps where status = 'to_paste'")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Settings → Sending health (BP-13, F-S4-11)", () => {
  test("@ctl:HEALTH.resume needs the whole checklist; then sending resumes at the restarted ramp", async ({ page }) => {
    const clean = await open(page, "/settings", { healthPause: true });
    await expect(page.getByText(/paused/i).first()).toBeVisible();
    const resume = page.locator("[data-contract='HEALTH.resume']");
    await expect(resume).toBeDisabled();
    const boxes = page.getByRole("group", { name: /before you resume/i }).getByRole("checkbox");
    const total = await boxes.count();
    expect(total).toBeGreaterThan(0);
    for (let i = 0; i < total; i++) await boxes.nth(i).check();
    await expect(resume).toBeEnabled();
    await resume.click(); // @ctl:HEALTH.resume
    await expect(page.getByText(/10 a day/i)).toBeVisible();
    expect(await n(page, "select 1 from mailboxes where paused_reason is not null")).toBe(0);
    expect(await n(page, "select 1 from mailboxes where daily_cap <= 10 and clean_days = 0")).toBe(1);
    expect(await n(page, "select 1 from health_events where action = 'resume'")).toBe(1);
    expect(await n(page, "select 1 from audit_log where action like '%resume%'")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Account → hard bounce (BP-13, F-S4-16)", () => {
  test("@ctl:BOUNCE.suggest uses the other contact; the new draft needs approval again", async ({ page }) => {
    const clean = await open(page, "/accounts", { hardBounce: { otherContact: true } });
    await expect(page.getByText(/email bounced/i).first()).toBeVisible();
    const people0 = await n(page, "select 1 from people where email_status <> 'invalid'");
    await page.waitForLoadState("networkidle"); // D234: no late chunk still loading under the click
    await page.locator("[data-contract='BOUNCE.suggest']").first().click(); // @ctl:BOUNCE.suggest
    await expect(page.getByText(/needs your approval/i).first()).toBeVisible();
    expect(await n(page, "select 1 from people where email_status = 'invalid'")).toBe(1);
    expect(await n(page, "select 1 from people where email_status <> 'invalid'")).toBe(people0);
    expect(await n(page, "select 1 from sequence_steps s join people p on p.id = s.person_id where p.email_status <> 'invalid' and s.status in ('draft','ready')")).toBeGreaterThan(0);
    expect(await n(page, "select 1 from sequence_steps s join people p on p.id = s.person_id where p.email_status <> 'invalid' and s.status in ('approved','scheduled')")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("BOUNCE.suggest with no other contact says so", async ({ page }) => {
    await open(page, "/accounts", { hardBounce: { otherContact: false } });
    await expect(page.getByText("No other contact found")).toBeVisible();
    await expect(page.locator("[data-contract='BOUNCE.suggest']")).toHaveCount(0);
  });

  test("UI-28: opening the screens by GET changes no suppression data", async ({ page }) => {
    await open(page, "/settings?add=jo@acme.example");
    expect(await n(page, "select 1 from suppression_global")).toBe(0);
  });
});
