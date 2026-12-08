// BP-16 acceptance: booking capture from the booking tool's own emails to the founder (F-S5-10).
// Code parses the .ics first and the text second; only a DKIM pass for the tool's domain counts
// (JOB-23); reschedules in any order (JOB-20); matching (JOB-25); unknown formats (JOB-29); the
// sequence stops (GC-C3 re-test) and the app sends nothing.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, approverCtx, seedSequence, count, stepStatuses as outbox, accountStatus } from "../support/booking-seed";
import { bookingEmail, otherInvite, MIN, HOUR, DAY } from "../support/booking";
import { parseBookingEmail } from "@/lib/booking/parse";
import { captureBookingEmails } from "@/lib/booking/capture";
import { acceptSuggestion, linkUnmatched, bookingLinkFor, saveBookingLink } from "@/lib/booking/actions";
import { reapStuckJobs } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

/** An account in sequence: step 1 sent, steps 2–3 queued (tests/support/booking-seed.ts, D512). */
const seedInSequence = (d: Db, domain = "brightwell.example.com") => seedSequence(d, { domain, steps: 3 });
const START = T0 + 4 * DAY; // Monday 14 Dec 2026, 17:00 UTC
const meetings = (d: Db) => d.query<{ status: string; starts_at: string; external_id: string; account_id: string | null; booking_source: string }>("select status, starts_at, external_id, account_id, booking_source from meetings");
const stepStatuses = (d: Db, s: Awaited<ReturnType<typeof seedInSequence>>) => outbox(d, s);

describe("parsing is code, .ics first (F-S5-10, JOB-29)", () => {
  // @spec: prompts/BP-16-booking.md "fields from the attached .ics first (UID, start, end, zone, attendees, METHOD), email text second"
  it("reads UID, start, end, attendees and kind from the .ics for both tools", () => {
    for (const tool of ["calendly", "cal_com"] as const) {
      const p = parseBookingEmail(bookingEmail({ tool, kind: "new", uid: `u-${tool}`, startMs: START, invitee: "dana@brightwell.example.com", receivedMs: T0 }));
      expect(p).toMatchObject({ status: "ok", tool, kind: "new", uid: `u-${tool}`, startsAtMs: START, endsAtMs: START + 30 * MIN });
      if (p.status === "ok") expect(p.attendees).toContain("dana@brightwell.example.com");
      const c = parseBookingEmail(bookingEmail({ tool, kind: "cancelled", uid: `u-${tool}`, startMs: START, invitee: "dana@brightwell.example.com", receivedMs: T0 }));
      expect(c).toMatchObject({ status: "ok", kind: "cancelled", uid: `u-${tool}` });
    }
  });

  // @spec: prompts/BP-16-booking.md "stored with parse status \"unknown format\", flagged on the capture-health line, no guessed meeting (JOB-29)"
  it("a changed format (no .ics, unfamiliar text) is stored as unknown_format and makes no meeting", async () => {
    db = await openMemoryDb();
    const s = await seedInSequence(db);
    const odd = bookingEmail({ tool: "calendly", kind: "new", uid: "u-odd", startMs: START, invitee: s.email, receivedMs: T0, withIcs: false, bodyText: "Something happened with your schedule. Open the app to see." });
    expect(parseBookingEmail(odd).status).toBe("unknown_format");
    await captureBookingEmails(db, { ws: s.ws, messages: [odd], nowMs: T0 });
    expect((await meetings(db)).rows).toEqual([]);
    const be = await db.query<{ parse_status: string }>("select parse_status from booking_emails");
    expect(be.rows).toEqual([{ parse_status: "unknown_format" }]);
    expect(await stepStatuses(db, s)).toEqual(["sent", "queued", "queued"]);
  });
});

describe("only a DKIM pass for the tool's domain counts (JOB-23)", () => {
  // @spec: prompts/BP-16-booking.md "A \"New Event\" email from a look-alike domain, or from the right domain without a DKIM pass → no meeting, nothing changes (JOB-23)."
  it("look-alike sender, no DKIM line, DKIM fail, or a pass for another domain: nothing changes", async () => {
    db = await openMemoryDb();
    const s = await seedInSequence(db);
    const forged = [
      bookingEmail({ tool: "calendly", kind: "new", uid: "f1", startMs: START, invitee: s.email, receivedMs: T0, fromDomain: "ca1endly.example.com" }),
      bookingEmail({ tool: "calendly", kind: "new", uid: "f2", startMs: START, invitee: s.email, receivedMs: T0, dkim: "none" }),
      bookingEmail({ tool: "cal_com", kind: "new", uid: "f3", startMs: START, invitee: s.email, receivedMs: T0, dkim: "fail" }),
      bookingEmail({ tool: "cal_com", kind: "new", uid: "f4", startMs: START, invitee: s.email, receivedMs: T0, dkim: "pass_other_domain" }),
    ];
    for (const m of forged) expect(parseBookingEmail(m).status, m.id).toBe("rejected");
    await captureBookingEmails(db, { ws: s.ws, messages: forged, nowMs: T0 });
    expect((await meetings(db)).rows).toEqual([]);
    expect(await stepStatuses(db, s)).toEqual(["sent", "queued", "queued"]);
    expect(await accountStatus(db, s.accountId)).toBe("in_sequence");
  });
});

describe("a booking stops the sequence and the app sends nothing (F-S5-10, GC-C3)", () => {
  // @spec: prompts/BP-16-booking.md "a meeting exists within 2 minutes, the account's sequence stops, nothing is sent (F-S5-10, GC-C3)"
  it("a new-booking email creates the meeting, cancels the unsent steps and any queued send, sends nothing", async () => {
    db = await openMemoryDb();
    const s = await seedInSequence(db);
    const r = await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "calendly", kind: "new", uid: "u-1", startMs: START, invitee: s.email, receivedMs: T0 })], nowMs: T0 + MIN });
    expect(r.created).toBe(1);
    const m = (await meetings(db)).rows;
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ status: "booked", external_id: "u-1", account_id: s.accountId, booking_source: "calendly" });
    expect(await stepStatuses(db, s)).toEqual(["sent", "cancelled", "cancelled"]);
    expect(await count(db, "select * from sends where status in ('queued', 'sending')")).toBe(0);
    expect(await count(db, "select * from sends")).toBe(3);
  });

  // @spec: prompts/BP-16-booking.md "A booking email that arrived while the app was closed → at next open, or when a send is due, the meeting is created first and the due step is cancelled (EM-69)."
  it("an email received while the app was closed is captured at the next check, and the due step is cancelled", async () => {
    db = await openMemoryDb();
    const s = await seedInSequence(db);
    const closedAt = T0 + DAY;
    const msg = bookingEmail({ tool: "cal_com", kind: "new", uid: "u-closed", startMs: START, invitee: s.email, receivedMs: closedAt });
    await captureBookingEmails(db, { ws: s.ws, messages: [msg], nowMs: T0 + 2 * DAY - MIN });
    expect((await meetings(db)).rows).toHaveLength(1);
    expect(await stepStatuses(db, s)).toEqual(["sent", "cancelled", "cancelled"]);
  });

  // @spec: prompts/BP-16-booking.md "A cancellation email → meeting cancelled."
  it("a cancellation alone marks the meeting cancelled (after the 15-minute window)", async () => {
    db = await openMemoryDb();
    const s = await seedInSequence(db);
    await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "calendly", kind: "new", uid: "u-c", startMs: START, invitee: s.email, receivedMs: T0 })], nowMs: T0 });
    await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "calendly", kind: "cancelled", uid: "u-c", startMs: START, invitee: s.email, receivedMs: T0 + HOUR })], nowMs: T0 + HOUR });
    await captureBookingEmails(db, { ws: s.ws, messages: [], nowMs: T0 + HOUR + 16 * MIN });
    expect((await meetings(db)).rows.map((m) => m.status)).toEqual(["cancelled"]);
  });
});

describe("reschedules and duplicates (JOB-20)", () => {
  const permutations: Array<[string, Array<"new_old" | "cancel_old" | "new_new" | "resched">]> = [
    ["cancel then new", ["new_old", "cancel_old", "new_new"]],
    ["new then cancel", ["new_old", "new_new", "cancel_old"]],
    ["one reschedule email", ["new_old", "resched"]],
  ];
  for (const [name, order] of permutations) {
    // @spec: prompts/BP-16-booking.md "A reschedule as cancel then new, new then cancel, or one reschedule email → one meeting, rescheduled, new time, never lost (JOB-20)."
    it(`${name}: ends rescheduled at the new time; the account stays in meeting`, async () => {
      db = await openMemoryDb();
      const s = await seedInSequence(db);
      const NEW = START + DAY;
      let t = T0;
      for (const step of order) {
        t += 2 * MIN;
        const m =
          step === "new_old" ? bookingEmail({ tool: "calendly", kind: "new", uid: "uid-old", startMs: START, invitee: s.email, receivedMs: t })
          : step === "cancel_old" ? bookingEmail({ tool: "calendly", kind: "cancelled", uid: "uid-old", startMs: START, invitee: s.email, receivedMs: t })
          : step === "new_new" ? bookingEmail({ tool: "calendly", kind: "new", uid: "uid-new", startMs: NEW, invitee: s.email, receivedMs: t })
          : bookingEmail({ tool: "calendly", kind: "rescheduled", uid: "uid-old", startMs: NEW, invitee: s.email, receivedMs: t });
        await captureBookingEmails(db, { ws: s.ws, messages: [m], nowMs: t });
      }
      await captureBookingEmails(db, { ws: s.ws, messages: [], nowMs: t + 20 * MIN });
      const live = (await db.query<{ status: string; starts_ms: number }>("select status, (extract(epoch from starts_at) * 1000)::bigint as starts_ms from meetings where status <> 'cancelled'")).rows;
      expect(live).toHaveLength(1);
      expect(live[0].status).toBe("rescheduled");
      expect(Number(live[0].starts_ms)).toBe(NEW);
      expect(await accountStatus(db, s.accountId)).toBe("meeting");
      expect(await stepStatuses(db, s)).toEqual(["sent", "cancelled", "cancelled"]);
    });
  }

  // @spec: prompts/BP-16-booking.md "The same email seen twice → one meeting (dedupe by message id and .ics UID)."
  it("the same email seen twice (and the same UID in a second email) makes one meeting", async () => {
    db = await openMemoryDb();
    const s = await seedInSequence(db);
    const m = bookingEmail({ tool: "cal_com", kind: "new", uid: "dup", startMs: START, invitee: s.email, receivedMs: T0, id: "same-id" });
    await captureBookingEmails(db, { ws: s.ws, messages: [m, m], nowMs: T0 });
    await captureBookingEmails(db, { ws: s.ws, messages: [m], nowMs: T0 + MIN });
    await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "cal_com", kind: "new", uid: "dup", startMs: START, invitee: s.email, receivedMs: T0 + 2 * MIN })], nowMs: T0 + 2 * MIN });
    expect((await meetings(db)).rows).toHaveLength(1);
    expect(await count(db, "select * from booking_emails")).toBe(2);
  });
});

describe("matching (JOB-25) and suggestions", () => {
  // @spec: prompts/BP-16-booking.md "Booking by an address matching no prospect → an \"unmatched meeting\" item to link by hand; booking from the prospect's company domain → matched to that account and its sequence paused (JOB-25; match order: invitee email, domain, tracking parameter)."
  it("a colleague's address matches by domain; a personal address is unmatched until linked by hand", async () => {
    db = await openMemoryDb();
    const s = await seedInSequence(db, "northwind.example.com");
    await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "calendly", kind: "new", uid: "col", startMs: START, invitee: "sam.colleague@northwind.example.com", receivedMs: T0 })], nowMs: T0 });
    expect((await meetings(db)).rows[0].account_id).toBe(s.accountId);
    const t = await seedInSequence(db, "fabrikam.example.com");
    const r = await captureBookingEmails(db, { ws: t.ws, messages: [bookingEmail({ tool: "calendly", kind: "new", uid: "pers", startMs: START, invitee: "lee.personal@mail.example.org", receivedMs: T0 })], nowMs: T0 });
    expect(r.unmatched).toBe(1);
    const um = (await db.query<{ id: string; account_id: string | null }>("select id, account_id from meetings where external_id = 'pers'")).rows[0];
    expect(um.account_id).toBeNull();
    expect(await stepStatuses(db, t)).toEqual(["sent", "queued", "queued"]);
    expect((await linkUnmatched(db, approverCtx(t.ws), { meetingId: um.id, accountId: t.accountId, personId: t.personId })).ok).toBe(true);
    expect((await db.query<{ account_id: string }>("select account_id from meetings where id = $1", [um.id])).rows[0].account_id).toBe(t.accountId);
    expect(await stepStatuses(db, t)).toEqual(["sent", "cancelled", "cancelled"]);
  });

  // @spec: prompts/BP-16-booking.md "match order: invitee email, domain, tracking parameter"
  it("a personal address booked through the prospect's tracked link matches by the link token", async () => {
    db = await openMemoryDb();
    const s = await seedInSequence(db, "contoso.example.com");
    await saveBookingLink(db, approverCtx(s.ws), { url: "https://cal.com/avery-founder/30min" });
    const link = await bookingLinkFor(db, { ws: s.ws, personId: s.personId });
    const token = new URL(link).search;
    expect(token.length).toBeGreaterThan(1);
    const m = bookingEmail({ tool: "cal_com", kind: "new", uid: "tok", startMs: START, invitee: "dana.home@mail.example.org", receivedMs: T0, bodyText: `New Event: 30 minute chat\nBooked from ${link}\n` });
    await captureBookingEmails(db, { ws: s.ws, messages: [m], nowMs: T0 });
    expect((await meetings(db)).rows[0].account_id).toBe(s.accountId);
  });

  // @spec: prompts/BP-16-booking.md "A calendar invitation (any tool) with a known prospect as attendee → suggestion \"Looks like a meeting with {name} — add it?\"; no meeting until the Owner presses \"Add it\"."
  it("another calendar's invitation is only a suggestion; Add it creates the meeting and stops the sequence", async () => {
    db = await openMemoryDb();
    const s = await seedInSequence(db);
    const r = await captureBookingEmails(db, { ws: s.ws, messages: [otherInvite({ uid: "inv-1", startMs: START, invitee: s.email, receivedMs: T0 })], nowMs: T0 });
    expect(r.suggestions).toBe(1);
    expect((await meetings(db)).rows).toEqual([]);
    const sug = (await db.query<{ id: string; text: string }>("select id, text from meeting_suggestions")).rows[0];
    expect(sug.text).toBe("Looks like a meeting with Dana Reyes — add it?");
    expect((await acceptSuggestion(db, approverCtx(s.ws), { suggestionId: sug.id, accept: true })).ok).toBe(true);
    expect((await meetings(db)).rows).toEqual([expect.objectContaining({ booking_source: "invitation", account_id: s.accountId })]);
    expect(await stepStatuses(db, s)).toEqual(["sent", "cancelled", "cancelled"]);
  });

  // @spec: prompts/BP-16-booking.md "BOOK.suggest.accept"
  it("Not a meeting dismisses the suggestion and changes nothing else", async () => {
    db = await openMemoryDb();
    const s = await seedInSequence(db);
    await captureBookingEmails(db, { ws: s.ws, messages: [otherInvite({ uid: "inv-2", startMs: START, invitee: s.email, receivedMs: T0 })], nowMs: T0 });
    const id = (await db.query<{ id: string }>("select id from meeting_suggestions")).rows[0].id;
    expect((await acceptSuggestion(db, approverCtx(s.ws), { suggestionId: id, accept: false })).ok).toBe(true);
    expect((await meetings(db)).rows).toEqual([]);
    expect(await stepStatuses(db, s)).toEqual(["sent", "queued", "queued"]);
    expect(await count(db, "select * from audit_log where action like 'booking.%'")).toBeGreaterThanOrEqual(1);
  });
});

describe("same-day kit job and the account guard", () => {
  // @spec: prompts/BP-16-booking.md "A same-day booking enqueues a `meeting_kit` job within 15 minutes; until BP-17 it waits with status \"waiting for BP-17\" and is not a heartbeat failure (D510)."
  it("a same-day booking enqueues one meeting_kit job due within 15 minutes; it is not reaped as stuck (D510)", async () => {
    db = await openMemoryDb();
    const s = await seedInSequence(db);
    const seen = T0 + MIN;
    await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "calendly", kind: "new", uid: "today", startMs: T0 + 3 * HOUR, invitee: s.email, receivedMs: T0 })], nowMs: seen });
    const jobs = (await db.query<{ run_ms: number; status: string }>("select (extract(epoch from run_after) * 1000)::bigint as run_ms, status from jobs where kind = 'meeting_kit'")).rows;
    expect(jobs).toHaveLength(1);
    expect(Number(jobs[0].run_ms)).toBeLessThanOrEqual(seen + 15 * MIN);
    await reapStuckJobs(db, { nowMs: seen + 2 * HOUR, stuckAfterMs: 10 * MIN });
    expect((await db.query<{ status: string }>("select status from jobs where kind = 'meeting_kit'")).rows[0].status).not.toBe("stuck");
    const t = await seedInSequence(db, "later.example.com");
    await captureBookingEmails(db, { ws: t.ws, messages: [bookingEmail({ tool: "calendly", kind: "new", uid: "later", startMs: T0 + 5 * DAY, invitee: t.email, receivedMs: T0 })], nowMs: seen });
    expect(await count(db, "select * from jobs where kind = 'meeting_kit'")).toBe(1);
  });

  // @spec: prompts/BP-16-booking.md "Account guard (D169): an account in `in_sequence` or `replied` moves to `meeting` with a history row when a non-cancelled meeting exists; an account with only a cancelled meeting does not move; a reschedule keeps `meeting`."
  it("in_sequence → meeting with a history row; a raw move with only a cancelled meeting is refused", async () => {
    db = await openMemoryDb();
    const s = await seedInSequence(db);
    await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "calendly", kind: "new", uid: "g1", startMs: START, invitee: s.email, receivedMs: T0 })], nowMs: T0 });
    expect(await accountStatus(db, s.accountId)).toBe("meeting");
    expect(await count(db, "select * from account_status_history where account_id = $1 and \"to\" = 'meeting'", [s.accountId])).toBe(1);
    const t = await seedInSequence(db, "nomeet.example.com");
    await db.query("insert into meetings (workspace_id, account_id, starts_at, booking_source, external_id, status) values ($1, $2, to_timestamp($3 / 1000.0), 'manual', 'cx', 'cancelled')", [t.ws, t.accountId, START]);
    await expect(db.query("update accounts set status = 'meeting' where id = $1", [t.accountId])).rejects.toThrow();
  });
  // @spec: prompts/BP-16-booking.md "Account guard (D169): an account in `in_sequence` or `replied` moves to `meeting` with a history row when a non-cancelled meeting exists"
  it("replied → meeting on a booking; a raw move with no meeting at all is refused; a meeting on an account in another state moves nothing", async () => {
    db = await openMemoryDb();
    const r = await seedSequence(db, { domain: "replied.example.com", status: "replied" });
    await expect(db.query("update accounts set status = 'meeting' where id = $1", [r.accountId])).rejects.toThrow();
    await captureBookingEmails(db, { ws: r.ws, messages: [bookingEmail({ tool: "cal_com", kind: "new", uid: "rp1", startMs: START, invitee: r.email, receivedMs: T0 })], nowMs: T0 });
    expect(await accountStatus(db, r.accountId)).toBe("meeting");
    const o = await seedSequence(db, { domain: "opp.example.com", status: "opportunity" });
    await captureBookingEmails(db, { ws: o.ws, messages: [bookingEmail({ tool: "cal_com", kind: "new", uid: "op1", startMs: START, invitee: o.email, receivedMs: T0 })], nowMs: T0 });
    expect(await accountStatus(db, o.accountId)).toBe("opportunity");
    expect(await count(db, "select * from meetings where external_id = 'op1' and account_id = $1", [o.accountId])).toBe(1);
  });
});
