import { test, expect, type Page } from "@playwright/test";
import { openBp26, readDb, n } from "./_bp26";

// BP-26: Outlook connect / disconnect (Setup → inbox step), other-channel tracks (Setup), bulk
// region (Accounts), not-now tasks (Today), proposed slots / OOO delegate / referral (Replies),
// re-engage (Accounts), no-show slots (Meetings). One test per interaction-contract row, tagged
// @ctl:<ID>, asserting the screen AND the database (BR-2); error / empty / forbidden cells are
// covered where the row has one. v1 has one founder per workspace (D118): every control is the
// Owner's. Nothing here sends: Outlook is the in-browser fake, every message stays a draft.

const csp = async (page: Page) => {
  await page.addInitScript(() => {
    (window as unknown as { __csp: number }).__csp = 0;
    document.addEventListener("securitypolicyviolation", () => {
      (window as unknown as { __csp: number }).__csp++;
    });
  });
};

test.describe("Setup → inbox step: Outlook (BP-26, F-S4-01)", () => {
  test("@ctl:INBOX.outlook Connect Outlook: connected, a mailbox row with mail_provider outlook, no token stored", async ({ page }) => {
    const clean = await openBp26(page, "/setup", { outlookMsal: "ok" });
    await page.locator("[data-contract='INBOX.outlook']").click(); // @ctl:INBOX.outlook
    await expect(page.getByText(/Outlook connected/i)).toBeVisible();
    await expect(page.getByText(/no Reply watcher|checks? for replies while the app is open/i)).toBeVisible();
    expect(await readDb<{ mail_provider: string }>(page, "select mail_provider from mailboxes")).toEqual([{ mail_provider: "outlook" }]);
    expect(await n(page, "select 1 from audit_log where action like 'inbox.outlook%'")).toBeGreaterThanOrEqual(1);
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect(stored).not.toMatch(/TESTONLY|accessToken|msal\./i);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:INBOX.outlook a tenant that needs admin approval gets a plain message and the manual path; nothing saved", async ({ page }) => {
    const clean = await openBp26(page, "/setup", { outlookMsal: "admin_approval" });
    await page.locator("[data-contract='INBOX.outlook']").click(); // @ctl:INBOX.outlook
    await expect(page.getByText(/admin|organi[sz]ation|IT/i).first()).toBeVisible();
    await expect(page.getByText(/AADSTS/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: /send by hand|copy and send|manual/i })).toBeVisible();
    expect(await n(page, "select 1 from mailboxes")).toBe(0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

  test("@ctl:INBOX.outlook.off Disconnect Outlook: back to the inbox step, mailbox paused, queued sends blocked, audit row", async ({ page }) => {
    const clean = await openBp26(page, "/setup", { outlookConnected: { queuedSends: 2 } });
    const audit0 = await n(page, "select 1 from audit_log");
    await page.locator("[data-contract='INBOX.outlook.off']").click(); // @ctl:INBOX.outlook.off
    await expect(page.locator("[data-contract='INBOX.outlook']")).toBeVisible();
    expect(await n(page, "select 1 from mailboxes where paused_reason is not null")).toBe(1);
    expect(await n(page, "select 1 from sends where status = 'sent'")).toBe(0);
    expect(await n(page, "select 1 from audit_log")).toBeGreaterThan(audit0);
    expect(clean.errors, clean.errors.join("\n")).toEqual([]);
  });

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

test.describe("Setup → other channels (BP-26, F-S4-14)", () => {
  test("@ctl:TRACK.channel ticking a warm-intros item saves it and shows that track's next step", async ({ page }) => {
    const clean = await openBp26(page, "/setup");
    const track = page.getByRole("region", { name: /warm intros/i });
    for (const name of [/warm intros/i, /events|dinners/i, /group chats/i, /demo slots/i]) await expect(page.getByRole("region", { name })).toBeVisible();
    const before = await track.getByTestId("next-step").innerText();
    await track.locator("[data-contract='TRACK.channel']").first().check(); // @ctl:TRACK.channel
    await expect(track.getByTestId("next-step")).not.toHaveText(before);
    expect(await n(page, "select 1 from track_items where track = 'warm_intros' and done_at is not null")).toBe(1);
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
});
