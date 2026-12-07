import { test, expect, type Page } from "@playwright/test";
import { gotoApp, waitForStorage, dbQuery } from "./_support";

// BP-16: booking link, booking capture from the fake mailbox, the "Booked" button, invitation
// suggestions, unmatched meetings and capture health. Each row asserts the screen and the database
// (BR-2). The app sends nothing: the sends table stays empty. E2E config for the in-browser fakes:
//   fakeGmailInbox: [{ booking: "calendly"|"cal_com", kind, invitee: "prospect"|"personal", dkim }]
//   seedInSequence: n   accounts in sequence (step 1 sent)
//   bookingLink: url    saved link
//   bookingSilenceDays: n   last booking email recognised n days ago

const signedIn = { signin: "success" as const, autoSignedIn: true, email: "founder@example.com", name: "Lane Founder" };
type Cfg = typeof signedIn & Record<string, unknown>;
const open = async (page: Page, cfg: Cfg, path = "/") => {
  const clean = await gotoApp(page, path, cfg as never);
  await waitForStorage(page);
  return clean;
};
const noSends = async (page: Page) => expect(await dbQuery(page, "select * from sends where status <> 'cancelled'")).toEqual([]);

test("@ctl:BOOK.link.save saving the booking link; a non-web address is refused", async ({ page }) => {
  const clean = await open(page, signedIn, "/settings");
  const field = page.getByLabel(/booking link/i);
  await field.fill("calendly");
  await page.locator("[data-contract='BOOK.link.save']").click(); // @ctl:BOOK.link.save
  await expect(page.getByRole("alert")).toBeVisible();
  expect((await dbQuery<{ booking_url: string | null }>(page, "select booking_url from workspaces"))[0].booking_url).toBeNull();
  await field.fill("https://calendly.com/avery-founder/30min");
  await page.locator("[data-contract='BOOK.link.save']").click();
  await expect(page.getByText("Saved — open it once to check it works")).toBeVisible();
  await expect(page.getByRole("link", { name: "Open my link" })).toHaveAttribute("href", "https://calendly.com/avery-founder/30min");
  expect((await dbQuery<{ booking_url: string }>(page, "select booking_url from workspaces"))[0].booking_url).toBe("https://calendly.com/avery-founder/30min");
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:BOOK.capture.test a recognised test booking shows the parsed time and keeps no meeting", async ({ page }) => {
  const clean = await open(page, { ...signedIn, bookingLink: "https://cal.com/avery-founder/30min", fakeGmailInbox: [{ booking: "cal_com", kind: "new", invitee: "self-test", dkim: "pass" }] }, "/settings");
  await page.locator("[data-contract='BOOK.capture.test']").click(); // @ctl:BOOK.capture.test
  await expect(page.getByText(/^Booking emails recognised/)).toBeVisible({ timeout: 120_000 });
  expect(await dbQuery(page, "select * from meetings")).toEqual([]);
  expect((await dbQuery(page, "select * from booking_emails where is_test")).length).toBe(1);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("F-S5-10 a booking email in the fake mailbox becomes a meeting and stops the sequence; a forged one does nothing", async ({ page }) => {
  const clean = await open(page, {
    ...signedIn,
    seedInSequence: 2,
    fakeGmailInbox: [
      { booking: "calendly", kind: "new", invitee: "prospect:0", dkim: "pass" },
      { booking: "calendly", kind: "new", invitee: "prospect:1", dkim: "none" },
    ],
  });
  await expect.poll(async () => (await dbQuery(page, "select * from meetings")).length, { timeout: 120_000 }).toBe(1);
  expect((await dbQuery<{ n: number }>(page, "select count(*)::int as n from sequence_steps where status = 'cancelled'"))[0].n).toBeGreaterThan(0);
  await noSends(page);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:BOOK.booked the Booked button creates a manual meeting and stops the sequence", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedInSequence: 1 }, "/accounts");
  await page.getByRole("link").filter({ hasText: /example\.com/ }).first().click();
  await page.locator("[data-contract='BOOK.booked']").click(); // @ctl:BOOK.booked
  await page.getByLabel(/date/i).fill("2030-01-15");
  await page.getByLabel(/time/i).first().fill("15:00");
  await page.getByRole("button", { name: /save|book/i }).last().click();
  await expect.poll(async () => (await dbQuery<{ booking_source: string }>(page, "select booking_source from meetings")).map((r) => r.booking_source)).toEqual(["manual"]);
  await noSends(page);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:BOOK.suggest.accept an invitation from another calendar is a suggestion until Add it", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedInSequence: 1, fakeGmailInbox: [{ invitation: true, invitee: "prospect:0" }] });
  const add = page.locator("[data-contract='BOOK.suggest.accept']").getByRole("button", { name: "Add it" });
  await expect(add).toBeVisible({ timeout: 120_000 });
  expect(await dbQuery(page, "select * from meetings")).toEqual([]);
  await add.click(); // @ctl:BOOK.suggest.accept
  await expect.poll(async () => (await dbQuery<{ booking_source: string }>(page, "select booking_source from meetings")).map((r) => r.booking_source)).toEqual(["invitation"]);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:BOOK.unmatched.link an unmatched meeting is linked to an account by hand", async ({ page }) => {
  const clean = await open(page, { ...signedIn, seedInSequence: 1, fakeGmailInbox: [{ booking: "calendly", kind: "new", invitee: "personal", dkim: "pass" }] });
  const link = page.locator("[data-contract='BOOK.unmatched.link']");
  await expect(link).toBeVisible({ timeout: 120_000 });
  await link.click(); // @ctl:BOOK.unmatched.link
  await page.getByRole("option").first().click();
  await expect.poll(async () => (await dbQuery<{ account_id: string | null }>(page, "select account_id from meetings"))[0]?.account_id ?? null).not.toBeNull();
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});

test("@ctl:BOOK.health.fix 14 days of silence shows the warning and the fix steps", async ({ page }) => {
  const clean = await open(page, { ...signedIn, bookingLink: "https://calendly.com/avery-founder/30min", bookingSilenceDays: 15, seedInSequence: 1 });
  await expect(page.getByText("Check that your booking tool emails you about new bookings")).toBeVisible();
  await page.locator("[data-contract='BOOK.health.fix']").click(); // @ctl:BOOK.health.fix
  await expect(page.getByRole("list").filter({ hasText: /notification|email/i }).first()).toBeVisible();
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
