import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, waitForToday, dbQuery, type E2EConfig } from "./_support";

// BP-16 Tier 1 controls: the "Booked" button, invitation suggestions, unmatched meetings and the
// setup test booking. Each asserts the screen and the database (BR-2), and that the app sends
// nothing. E2E config for the in-browser fakes (src/lib/app/booking-e2e.ts):
//   seedInSequence: n          accounts in sequence (step 1 sent, steps 2-3 queued), contact dana@acctN.example.com
//   fakeGmailInbox: [...]      booking-tool emails / invitations in the fake Gmail before the first check
//   bookingLink: url           a saved booking link
// window.__GTM_TEST_GMAIL__.deliverBooking(spec) delivers one more email later (e2e only).

const base = { signin: "success", autoSignedIn: true, email: "founder@example.com", name: "Lane Founder", gmailConnected: true } as const;
const cfg = (extra: Record<string, unknown>): E2EConfig => ({ ...base, ...extra }) as E2EConfig;
const open = async (page: Page, c: E2EConfig, path = "/") => {
  const clean = await gotoApp(page, path, c);
  // D240: on Today, wait for the deck so late panels can't move a control mid-click (D232).
  if (path === "/") await waitForToday(page);
  else await waitForStorage(page);
  return clean;
};
const queued = async (page: Page) => Number((await dbQuery<{ n: number }>(page, "select count(*)::int as n from sends where status in ('queued','sending')"))[0].n);

test("@ctl:BOOK.booked the Booked button creates a manual meeting, stops the sequence and refuses a past date", async ({ page }) => {
  // @spec: prompts/BP-16-booking.md BOOK.booked ("Booked": meeting created, steps cancelled, audit row)
  const clean = await open(page, cfg({ seedInSequence: 1 }), "/accounts");
  const id = (await dbQuery<{ id: string }>(page, "select id from accounts limit 1"))[0].id;
  await page.goto(`/accounts/view?id=${id}`);
  await waitForStorage(page);
  expect(await queued(page)).toBe(2);
  await page.locator("[data-contract='BOOK.booked']").click(); // @ctl:BOOK.booked
  await page.getByLabel("Date").fill("2020-01-15");
  await page.getByLabel("Time").fill("15:00");
  await page.getByRole("button", { name: "Save meeting" }).click();
  await expect(page.locator("#booked-form").getByRole("alert")).toContainText("already passed");
  expect(await dbQuery(page, "select * from meetings")).toEqual([]);
  await page.getByLabel("Date").fill("2030-01-15");
  await page.getByRole("button", { name: "Save meeting" }).click();
  await expect(page.getByText(/Meeting saved/)).toBeVisible();
  const m = await dbQuery<{ booking_source: string; status: string }>(page, "select booking_source, status from meetings");
  expect(m).toEqual([{ booking_source: "manual", status: "booked" }]);
  expect(await queued(page)).toBe(0);
  expect((await dbQuery<{ status: string }>(page, "select status from accounts"))[0].status).toBe("meeting");
  expect((await dbQuery(page, "select * from audit_log where action = 'booking.booked'")).length).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:BOOK.suggest.accept an invitation from another calendar is only a suggestion until Add it", async ({ page }) => {
  // @spec: prompts/BP-16-booking.md "no meeting until the Owner presses \"Add it\""
  const clean = await open(page, cfg({ seedInSequence: 1, fakeGmailInbox: [{ invitation: true, invitee: "prospect:0" }] }));
  const card = page.locator("div[data-contract='BOOK.suggest.accept']");
  await expect(card).toContainText("Looks like a meeting with Dana Reyes — add it?", { timeout: 30_000 });
  expect(await dbQuery(page, "select * from meetings")).toEqual([]);
  expect(await queued(page)).toBe(2);
  await card.getByRole("button", { name: "Add it" }).click(); // @ctl:BOOK.suggest.accept
  await expect(card).toHaveCount(0);
  const m = await dbQuery<{ booking_source: string }>(page, "select booking_source from meetings");
  expect(m.map((r) => r.booking_source)).toEqual(["invitation"]);
  expect(await queued(page)).toBe(0);
  expect((await dbQuery(page, "select * from audit_log where action = 'booking.suggestion.accept'")).length).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:BOOK.unmatched.link an unmatched meeting is linked to an account by hand, and that sequence stops", async ({ page }) => {
  // @spec: prompts/BP-16-booking.md "BOOK.unmatched.link (sequence stopped on link)"
  const clean = await open(page, cfg({ seedInSequence: 1, fakeGmailInbox: [{ booking: "calendly", kind: "new", invitee: "personal", dkim: "pass" }] }));
  const item = page.locator("div[data-contract='BOOK.unmatched.link']");
  await expect(item).toBeVisible({ timeout: 30_000 });
  expect((await dbQuery<{ account_id: string | null }>(page, "select account_id from meetings"))[0].account_id).toBeNull();
  expect(await queued(page)).toBe(2);
  await item.getByLabel("Which account?").selectOption({ index: 1 });
  await item.getByRole("button", { name: "Link" }).click(); // @ctl:BOOK.unmatched.link
  await expect(item).toHaveCount(0);
  expect((await dbQuery<{ account_id: string | null }>(page, "select account_id from meetings"))[0].account_id).not.toBeNull();
  expect(await queued(page)).toBe(0);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:BOOK.capture.test a recognised test booking shows the parsed time and keeps no meeting", async ({ page }) => {
  // @spec: prompts/BP-16-booking.md BOOK.capture.test
  const clean = await open(page, cfg({ bookingLink: "https://cal.com/avery-founder/30min" }), "/settings?section=booking");
  await page.locator("[data-contract='BOOK.capture.test']").click(); // @ctl:BOOK.capture.test
  await expect(page.getByText(/Waiting for the booking email/)).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { __GTM_TEST_GMAIL__: { deliverBooking: (s: unknown) => void } }).__GTM_TEST_GMAIL__.deliverBooking({ booking: "cal_com", kind: "new", invitee: "self-test", dkim: "pass" }),
  );
  await expect(page.getByText(/^Booking emails recognised/)).toBeVisible({ timeout: 30_000 });
  expect(await dbQuery(page, "select * from meetings")).toEqual([]);
  expect((await dbQuery(page, "select * from booking_emails where is_test")).length).toBe(1);
  expect((await dbQuery(page, "select * from audit_log where action = 'booking.test.start'")).length).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("F-S5-10 a booking email in the fake mailbox becomes a meeting and stops the sequence; a forged one does nothing", async ({ page }) => {
  // @spec: prompts/BP-16-booking.md "a meeting exists within 2 minutes, the account's sequence stops, nothing is sent (F-S5-10, GC-C3)"
  const clean = await open(page, cfg({
    seedInSequence: 2,
    fakeGmailInbox: [
      { booking: "calendly", kind: "new", invitee: "prospect:0", dkim: "pass" },
      { booking: "calendly", kind: "new", invitee: "prospect:1", dkim: "none" },
    ],
  }));
  await expect.poll(async () => (await dbQuery(page, "select * from meetings")).length, { timeout: 30_000 }).toBe(1);
  expect(await queued(page)).toBe(2);
  expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from accounts where status = 'meeting'"))[0].n).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
