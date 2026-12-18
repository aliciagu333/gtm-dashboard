import { test, expect, type Page } from "@playwright/test";
import { openBp26, readDb, n } from "./_bp26";

// BP-26 part 2 (D596), moved verbatim from bp-26-sending-extras.spec.ts (tests-first d26e19e):
// needs BP-07/09/11/15/17 and BP-25, so it is listed in tests/ci-exclusions.json needsProvider.

const csp = async (page: Page) => {
  await page.addInitScript(() => {
    (window as unknown as { __csp: number }).__csp = 0;
    document.addEventListener("securitypolicyviolation", () => {
      (window as unknown as { __csp: number }).__csp++;
    });
  });
};

test.describe("Setup → inbox step: Outlook (BP-26, F-S4-01)", () => {
  test("SEC-50 re-test: with MSAL loaded, XSS payloads in every untrusted field run no script and the CSP report count is 0", async ({ page }) => {
    let dialogs = 0;
    page.on("dialog", (d) => {
      dialogs++;
      void d.dismiss();
    });
    await csp(page);
    const clean = await openBp26(page, "/replies", { outlookConnected: {}, xssPayloads: true, referral: {}, oooDelegate: {} });
    await expect(page.locator("[data-contract='REFERRAL.accept']").first()).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __csp: number }).__csp)).toBe(0);
    expect(dialogs).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Accounts (BP-26)", () => {
  test("@ctl:REGION.bulk Set region on 20 selected rows: rows updated, the suppressed one skipped and named", async ({ page }) => {
    const clean = await openBp26(page, "/accounts", { bulkPeople: { count: 20, suppressed: [6] } });
    const audit0 = await n(page, "select 1 from audit_log");
    const boxes = page.getByRole("checkbox", { name: /select/i });
    await expect(boxes).toHaveCount(20);
    for (let i = 0; i < 20; i++) await boxes.nth(i).check();
    await page.locator("[data-contract='REGION.bulk']").click(); // @ctl:REGION.bulk
    await page.getByRole("option", { name: /^EU|European Union/i }).click();
    await expect(page.getByText(/19 (rows |people )?updated/i)).toBeVisible();
    await expect(page.getByText(/skipped/i)).toBeVisible();
    await expect(page.getByText("Person 7")).toBeVisible();
    expect(await n(page, "select 1 from people where region = 'eu'")).toBe(19);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:REENGAGE.add Re-engage with a dated signal 100 days after the loss: back to watch with the signal shown", async ({ page }) => {
    const clean = await openBp26(page, "/accounts", { lostAccount: { lostDaysAgo: 120, signalDaysAfterLoss: 100 } });
    await page.locator("[data-contract='REENGAGE.add']").first().click(); // @ctl:REENGAGE.add
    await expect(page.getByText(/watch/i).first()).toBeVisible();
    await expect(page.getByText(/signal|raised|launch|hiring|news/i).first()).toBeVisible();
    expect(await readDb<{ status: string }>(page, "select status from accounts")).toEqual([{ status: "watch" }]);
    expect(await n(page, "select 1 from account_status_history where \"from\" = 'lost' and \"to\" = 'watch'")).toBe(1);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:REENGAGE.add without a dated signal is refused with the reason; nothing changes", async ({ page }) => {
    const clean = await openBp26(page, "/accounts", { lostAccount: { lostDaysAgo: 120, signalDaysAfterLoss: null } });
    await page.locator("[data-contract='REENGAGE.add']").first().click(); // @ctl:REENGAGE.add
    await expect(page.getByText(/new (dated )?signal/i).first()).toBeVisible();
    expect(await readDb<{ status: string }>(page, "select status from accounts")).toEqual([{ status: "lost" }]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Today → not-now tasks (BP-26, F-S5-05)", () => {
  test("@ctl:NOTNOW.task opening and editing the date shows the 30–45 day window and saves the task", async ({ page }) => {
    const clean = await openBp26(page, "/", { notNow: { daysAgo: 2 } });
    const task = page.locator("[data-contract='NOTNOW.task']").first();
    await task.click(); // @ctl:NOTNOW.task
    await expect(page.getByText(/30.{1,3}45 days/i).first()).toBeVisible();
    const before = await readDb<{ due: string }>(page, "select due_at::text as due from tasks where kind = 'not_now'");
    await page.getByLabel(/follow-up date|date/i).fill("");
    await page.getByRole("button", { name: /\+?\s?1 week|later|45 days/i }).first().click();
    await page.getByRole("button", { name: /save/i }).click();
    const after = await readDb<{ due: string }>(page, "select due_at::text as due from tasks where kind = 'not_now'");
    expect(after).toHaveLength(1);
    expect(after[0].due).not.toBe(before[0].due);
    await expect(page.getByText(/re-contact (is )?(refused|blocked)|only on a new signal/i).first()).toBeVisible();
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Replies (BP-26)", () => {
  test("@ctl:SLOTS.pick Pick 2 times: both shown in the prospect's zone, the draft body updated, the approval voided", async ({ page }) => {
    const clean = await openBp26(page, "/replies", { meetingRequestDraft: { timeZone: "Europe/London", approved: true } });
    await page.locator("[data-contract='SLOTS.pick']").first().click(); // @ctl:SLOTS.pick
    const pickers = page.getByRole("button", { name: /^(Mon|Tue|Wed|Thu|Fri)/ });
    await pickers.nth(0).click();
    await pickers.nth(1).click();
    await page.getByRole("button", { name: /use these|add to draft|done/i }).click();
    await expect(page.getByText(/London/).first()).toBeVisible();
    const body = await readDb<{ body: string }>(page, "select body from message_bodies where reply_draft_id is not null order by created_at desc limit 1");
    expect(body[0].body.split("\n").filter((l) => /\b\d{1,2}(:\d\d)?\s?(AM|PM)?\b/i.exec(l) && /Mon|Tue|Wed|Thu|Fri/.exec(l)).length).toBeGreaterThanOrEqual(2);
    expect(await n(page, "select 1 from approvals where subject_type = 'reply' and undone_at is null")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:SLOTS.pick a person with no confirmed zone: the slots say their zone unknown", async ({ page }) => {
    const clean = await openBp26(page, "/replies", { meetingRequestDraft: { timeZone: null } });
    await page.locator("[data-contract='SLOTS.pick']").first().click(); // @ctl:SLOTS.pick
    const pickers = page.getByRole("button", { name: /^(Mon|Tue|Wed|Thu|Fri)/ });
    await pickers.nth(0).click();
    await pickers.nth(1).click();
    await page.getByRole("button", { name: /use these|add to draft|done/i }).click();
    await expect(page.getByText(/their zone unknown/i).first()).toBeVisible();
    const body = await readDb<{ body: string }>(page, "select body from message_bodies where reply_draft_id is not null order by created_at desc limit 1");
    expect(body[0].body).toMatch(/their zone unknown/i);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:OOO.delegate Add the delegate as a contact: saved only after confirming, with an audit row", async ({ page }) => {
    const clean = await openBp26(page, "/replies", { oooDelegate: {} });
    expect(await n(page, "select 1 from people where email = 'sam.ortiz@brightwell.example.com'")).toBe(0);
    await expect(page.getByText(/paused until/i).first()).toBeVisible();
    await page.locator("[data-contract='OOO.delegate']").first().click(); // @ctl:OOO.delegate
    await expect(page.getByText(/Sam Ortiz/).first()).toBeVisible();
    expect(await n(page, "select 1 from people where email = 'sam.ortiz@brightwell.example.com'")).toBe(1);
    expect(await n(page, "select 1 from audit_log where action like '%delegate%'")).toBeGreaterThanOrEqual(1);
    expect(await n(page, "select 1 from sends")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:OOO.delegate a suppressed delegate is refused with the reason", async ({ page }) => {
    const clean = await openBp26(page, "/replies", { oooDelegate: { suppressed: true } });
    await page.locator("[data-contract='OOO.delegate']").first().click(); // @ctl:OOO.delegate
    await expect(page.getByText(/opted out|do-not-contact/i).first()).toBeVisible();
    expect(await n(page, "select 1 from people where email = 'sam.ortiz@brightwell.example.com'")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:REFERRAL.accept Add referred person after confirming permission: a new top-priority account and person", async ({ page }) => {
    const clean = await openBp26(page, "/replies", { referral: {} });
    await page.getByRole("checkbox", { name: /asked .*permission|permission/i }).check();
    await page.locator("[data-contract='REFERRAL.accept']").first().click(); // @ctl:REFERRAL.accept
    await expect(page.getByText(/Jo Kim/).first()).toBeVisible();
    expect(await readDb<{ r: string }>(page, "select a.top_priority_reason as r from accounts a join people p on p.account_id = a.id where p.email = 'jo@northwind.example.com'")).toEqual([{ r: "referral" }]);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:REFERRAL.accept a suppressed referral is refused with the reason and nothing is created", async ({ page }) => {
    const clean = await openBp26(page, "/replies", { referral: { suppressed: true } });
    const accounts0 = await n(page, "select 1 from accounts");
    await page.getByRole("checkbox", { name: /asked .*permission|permission/i }).check();
    await page.locator("[data-contract='REFERRAL.accept']").first().click(); // @ctl:REFERRAL.accept
    await expect(page.getByText(/opted out|do-not-contact/i).first()).toBeVisible();
    expect(await n(page, "select 1 from accounts")).toBe(accounts0);
    expect(await n(page, "select 1 from people where email = 'jo@northwind.example.com'")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});

test.describe("Meetings → no-show (BP-26, F-S5-07)", () => {
  test("@ctl:NOSHOW.slots Offer 2 new times: a draft with 2 slots in their zone, needing approval", async ({ page }) => {
    // D256: the 2 new times must fall in New York work hours within 48 hours, so the clock is
    // pinned to a Tuesday morning there; on a Friday afternoon no 2 such times exist.
    await page.clock.setFixedTime(new Date("2026-12-15T14:00:00Z"));
    const clean = await openBp26(page, "/meetings", { noShow: { timeZone: "America/New_York" } });
    await page.locator("[data-contract='NOSHOW.slots']").first().click(); // @ctl:NOSHOW.slots
    await expect(page.getByText(/New York|Eastern/i).first()).toBeVisible();
    await expect(page.getByText(/needs your approval|waiting for approval|approve/i).first()).toBeVisible();
    expect(await n(page, "select 1 from tasks where kind = 'no_show_slots'")).toBe(1);
    expect(await n(page, "select 1 from tasks t join reply_drafts d on d.id = t.draft_id where t.kind = 'no_show_slots'")).toBe(1);
    expect(await n(page, "select 1 from approvals where undone_at is null")).toBe(0);
    expect(await n(page, "select 1 from sends")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:NOSHOW.slots with no 2 work-hour times in 48 hours it says so and makes no draft (D256)", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-18T20:30:00Z")); // Friday 3:30 pm in New York
    const clean = await openBp26(page, "/meetings", { noShow: { timeZone: "America/New_York" } });
    await page.locator("[data-contract='NOSHOW.slots']").first().click();
    await expect(page.getByText(/No 2 open times/).first()).toBeVisible();
    await expect(page.getByText(/Draft ready/)).toHaveCount(0);
    expect(await n(page, "select 1 from tasks where kind = 'no_show_slots'")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });
});
