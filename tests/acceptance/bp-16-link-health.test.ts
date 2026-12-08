// BP-16 acceptance: the booking link and its tracking parameter (F-S5-04), times in the right zone
// (EM-66, JOB-24), the "Booked" button, the setup test booking and capture health (JOB-26,
// JOB-29), and the contract rows' data effects (BR-2).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, wsOf, approverCtx, seedSequence, count, stepStatuses } from "../support/booking-seed";
import { bookingEmail, MIN, DAY } from "../support/booking";
import { saveBookingLink, bookingLinkFor, meetingRequestLine, markBooked, testBookingStatus, bookingCaptureHealth, BOOKING_FIX_STEPS } from "@/lib/booking/actions";
import { captureBookingEmails } from "@/lib/booking/capture";
import { meetingTimes, slotLine } from "@/lib/booking/time";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("booking link (F-S5-04)", () => {
  // @spec: prompts/BP-16-booking.md "BOOK.link.save and BOOK.health.fix change nothing outside the browser"
  it("BOOK.link.save stores an https link with an audit row; anything else is refused with a plain message", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    for (const bad of ["calendly", "ftp://cal.com/x", "javascript:alert(1)", ""]) {
      const r = await saveBookingLink(db, approverCtx(ws), { url: bad });
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(r.message.length).toBeGreaterThan(0);
    }
    expect((await db.query<{ booking_url: string | null }>("select booking_url from workspaces")).rows[0].booking_url).toBeNull();
    const ok = await saveBookingLink(db, approverCtx(ws), { url: "https://calendly.com/avery-founder/30min" });
    expect(ok).toMatchObject({ ok: true, data: { message: "Saved — open it once to check it works" } });
    expect((await db.query<{ booking_url: string }>("select booking_url from workspaces")).rows[0].booking_url).toBe("https://calendly.com/avery-founder/30min");
    expect(await count(db, "select * from audit_log where action like 'booking.link%'")).toBe(1);
    expect((await saveBookingLink(db, approverCtx(ws, { role: "member" }), { url: "https://cal.com/x" })).ok).toBe(false);
  });

  // @spec: prompts/BP-16-booking.md "A meeting-request reply draft contains the founder's booking link with that prospect's tracking parameter (F-S5-04)."
  it("each prospect gets the link with their own tracking parameter, and the meeting-request line carries it", async () => {
    db = await openMemoryDb();
    const a = await seedSequence(db, { domain: "one.example.com" });
    const b = await seedSequence(db, { domain: "two.example.com" });
    await saveBookingLink(db, approverCtx(a.ws), { url: "https://cal.com/avery-founder/30min" });
    const la = await bookingLinkFor(db, { ws: a.ws, personId: a.personId });
    const lb = await bookingLinkFor(db, { ws: a.ws, personId: b.personId });
    expect(la.startsWith("https://cal.com/avery-founder/30min?")).toBe(true);
    expect(la).not.toBe(lb);
    expect(await bookingLinkFor(db, { ws: a.ws, personId: a.personId })).toBe(la);
    expect(la).not.toContain(a.personId);
    expect(la).not.toMatch(/dana|example\.com.*@/i);
    expect(await meetingRequestLine(db, { ws: a.ws, personId: a.personId })).toContain(la);
  });
});

describe("times in the right zone (EM-66, JOB-24)", () => {
  // @spec: prompts/BP-16-booking.md "A London attendee and a Los Angeles founder → meeting shown in the founder's zone; times in reply copy name London time; stored in UTC with the attendee zone (EM-66, JOB-24)."
  it("stored as a UTC instant with the attendee's zone; shown in the founder's zone; copy names London time", () => {
    const at = Date.parse("2026-12-15T15:00:00Z"); // Tue 3:00 pm London, 7:00 am Los Angeles
    const t = meetingTimes({ startsAtMs: at, attendeeZone: "Europe/London", founderZone: "America/Los_Angeles" });
    expect(t.founder).toBe("Tuesday 15 Dec, 7:00 am");
    expect(t.attendee).toBe("3:00 pm London time");
    expect(slotLine(at, "Europe/London")).toBe("Tuesday 3:00 pm London time");
  });

  // @spec: prompts/BP-16-booking.md "stored in UTC with the attendee zone (EM-66, JOB-24)"
  it("a TZID start across the UK clock change is read to the right UTC instant", async () => {
    const { parseBookingEmail } = await import("@/lib/booking/parse");
    const before = parseBookingEmail(bookingEmail({ tool: "calendly", kind: "new", uid: "dst1", startMs: 0, invitee: "x@a.example.com", receivedMs: T0, local: { tzid: "Europe/London", start: "20270326T100000", end: "20270326T103000" } }));
    const after = parseBookingEmail(bookingEmail({ tool: "calendly", kind: "rescheduled", uid: "dst1", startMs: 0, invitee: "x@a.example.com", receivedMs: T0, local: { tzid: "Europe/London", start: "20270329T100000", end: "20270329T103000" } }));
    expect(before).toMatchObject({ status: "ok", startsAtMs: Date.parse("2027-03-26T10:00:00Z"), zone: "Europe/London" });
    expect(after).toMatchObject({ status: "ok", startsAtMs: Date.parse("2027-03-29T09:00:00Z"), zone: "Europe/London" });
  });
});

describe("Booked button (BOOK.booked)", () => {
  // @spec: prompts/BP-16-booking.md "BOOK.booked (\"Booked\": meeting created, steps cancelled, audit row)"
  it("creates a manual meeting in the picked zone, stops the steps, audits; a past date is refused", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 2 });
    const past = await markBooked(db, approverCtx(s.ws), { accountId: s.accountId, personId: s.personId, local: "2026-12-01T10:00", zone: "Europe/London", nowMs: T0 });
    expect(past.ok).toBe(false);
    const r = await markBooked(db, approverCtx(s.ws), { accountId: s.accountId, personId: s.personId, local: "2026-12-15T15:00", zone: "Europe/London", nowMs: T0 });
    expect(r.ok).toBe(true);
    const m = (await db.query<{ booking_source: string; starts_ms: number; status: string }>("select booking_source, (extract(epoch from starts_at) * 1000)::bigint as starts_ms, status from meetings")).rows;
    expect(m).toEqual([{ booking_source: "manual", starts_ms: expect.anything(), status: "booked" }]);
    expect(Number(m[0].starts_ms)).toBe(Date.parse("2026-12-15T15:00:00Z"));
    expect(await stepStatuses(db, s)).toEqual(["sent", "cancelled"]);
    expect(await count(db, "select * from audit_log where action like 'booking.booked%'")).toBe(1);
    expect(await count(db, "select * from sends where status in ('queued', 'sending')")).toBe(0);
  });
});

describe("setup test booking and capture health (JOB-26, JOB-29)", () => {
  // @spec: prompts/BP-16-booking.md "BOOK.capture.test"
  it("a recognised test booking reads 'Booking emails recognised' with the time and keeps no meeting", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await saveBookingLink(db, approverCtx(ws), { url: "https://calendly.com/avery-founder/30min" });
    const startedAtMs = T0;
    const test = bookingEmail({ tool: "calendly", kind: "new", uid: "selftest", startMs: T0 + DAY, invitee: "founder+booking-test@lane.example.com", receivedMs: T0 + 2 * MIN });
    await captureBookingEmails(db, { ws, messages: [test], nowMs: T0 + 3 * MIN, testBooking: { startedAtMs } });
    const st = await testBookingStatus(db, ws, { startedAtMs, nowMs: T0 + 3 * MIN });
    expect(st.state).toBe("recognised");
    expect(st.message).toMatch(/^Booking emails recognised/);
    expect(await count(db, "select * from meetings")).toBe(0);
    expect(await count(db, "select * from booking_emails where is_test")).toBe(1);
  });

  // @spec: prompts/BP-16-booking.md "The setup test booking does not arrive within 10 minutes → setup shows how to turn on the tool's booking emails, and the \"Booked\" button still works (JOB-26)."
  it("nothing in 10 minutes: timed out with the fix steps and the Booked button offered", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    expect((await testBookingStatus(db, ws, { startedAtMs: T0, nowMs: T0 + 9 * MIN })).state).toBe("waiting");
    const st = await testBookingStatus(db, ws, { startedAtMs: T0, nowMs: T0 + 10 * MIN + 1 });
    expect(st.state).toBe("timed_out");
    expect(st.fixSteps).toEqual(BOOKING_FIX_STEPS);
    expect(st.offerBookedButton).toBe(true);
  });

  // @spec: prompts/BP-16-booking.md "plain warning when the link is in use but nothing recognised for 14 days"
  it("14 days of silence while the link is in use warns in plain words; an unknown-format email is flagged", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    await saveBookingLink(db, approverCtx(s.ws), { url: "https://cal.com/avery-founder/30min" });
    await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "cal_com", kind: "new", uid: "h1", startMs: T0 + DAY, invitee: "dana@acct.example.com", receivedMs: T0 })], nowMs: T0 });
    const fresh = await bookingCaptureHealth(db, s.ws, { nowMs: T0 + DAY, linkInUse: true });
    expect(fresh.warning).toBeNull();
    expect(fresh.lastRecognisedAtMs).toBe(T0);
    const stale = await bookingCaptureHealth(db, s.ws, { nowMs: T0 + 15 * DAY, linkInUse: true });
    expect(stale.warning).toBe("Check that your booking tool emails you about new bookings");
    expect((await bookingCaptureHealth(db, s.ws, { nowMs: T0 + 15 * DAY, linkInUse: false })).warning).toBeNull();
    await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "cal_com", kind: "new", uid: "h2", startMs: T0 + DAY, invitee: "x@a.example.com", receivedMs: T0 + 15 * DAY, withIcs: false, bodyText: "Your schedule changed." })], nowMs: T0 + 15 * DAY });
    expect((await bookingCaptureHealth(db, s.ws, { nowMs: T0 + 15 * DAY, linkInUse: true })).unknownFormats).toBe(1);
  });
});
