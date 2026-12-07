// BP-23 tests-first (tests-ahead draft): notifications (F-S9-04, D116 as amended by D118, D563).
// One notify() is the only way to raise a real-time alert; only six types are real-time, any other
// lands in the digest; the digest is one daily count summary at the founder's local time (IANA
// zone, DST-safe, DB-66), shown when the app is open at that time or at the next open after it,
// optionally emailed to the founder's own address; nothing carries a body.
//
// Module API these tests fix for the builder:
//   @/lib/notify/notify
//     REALTIME_TYPES = ["positive_reply", "meeting_booked_or_changed", "meeting_in_2h", "opt_out", "send_failure", "bounce_spike"]
//     notify(db, { ws, type, subjectId, counts? }) -> { ok, realtime: boolean }
//       realtime types write an in_app and a browser row (and email_self when also_email_me);
//       any other type writes no browser or email row and is counted in the digest only.
//   @/lib/notify/digest
//     nextDigestAt({ digestTime: "HH:MM", tz }, nowMs) -> epoch ms of the next local digest time
//     buildDigest(db, ws, { sinceMs, untilMs }) -> { counts: Record<type, number>, text }
//     digestToShow(db, ws, { nowMs }) -> null | { dueAtMs, counts, text }   (due and not yet shown)
//     markDigestShown(db, ws, { dueAtMs })
//     emailDigest(db, { ws, signedInEmail, to, gmail, nowMs }) -> { ok, code? } (BP-09's sendEmailToSelf; only with also_email_me)
//   @/lib/notify/prefs
//     saveNotifPrefs(db, ctx, { digestTime, tz, alsoEmailMe, idempotencyId }) -> ActionResult (runAction; audit row)
//     readNotifPrefs(db, ws) -> { digestTime, tz, alsoEmailMe }
//     defaultNotifPrefs(browserTz) -> { digestTime, tz: browserTz, alsoEmailMe: false }
//   tooling/checks/notify-route.mjs  scanNotifyRoutes({ root, paths? }) -> { ok, violations }
//     (a write to notifications_outbox outside src/lib/notify/ is a violation; fixture
//      tooling/rail-fixtures/notify-direct-insert.ts)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { ROOT, fixture } from "../support/helpers";
import { T0, DAY, FOUNDER_EMAIL, count } from "../support/data-rights";
import { seedSequence } from "../support/approval";
import { REALTIME_TYPES, notify } from "@/lib/notify/notify";
import { nextDigestAt, buildDigest, digestToShow, markDigestShown, emailDigest } from "@/lib/notify/digest";
import { saveNotifPrefs, readNotifPrefs, defaultNotifPrefs } from "@/lib/notify/prefs";
import { scanNotifyRoutes } from "../../tooling/checks/notify-route.mjs";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const wsOf = async (d: Db) => (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
const owner = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
let idem = 0;
const key = () => `bp23-notif-${++idem}`;

function fakeGmail() {
  const sent: Array<{ to: string; raw: string }> = [];
  return {
    sent,
    async send(msg: { to: string; raw: string }) {
      sent.push(msg);
      return { ok: true as const, data: { id: `g-${sent.length}` } };
    },
  };
}

describe("BP-23 real-time alerts are only the six (F-S9-04, D563)", () => {
  it("the real-time list is exactly the six types in the feature", () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "real-time only for positive reply, meeting booked or changed, meeting in 2 hours, opt-out, send failure or bounce spike"
    expect([...REALTIME_TYPES].sort()).toEqual(["bounce_spike", "meeting_booked_or_changed", "meeting_in_2h", "opt_out", "positive_reply", "send_failure"]);
  });

  it("each of the six raises an in-app and a browser alert; any other type lands only in the digest", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "a type outside the listed six can only land in the digest"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    for (const type of REALTIME_TYPES) {
      const r = await notify(db, { ws, type, subjectId: `s-${type}` });
      expect(r, type).toMatchObject({ ok: true, realtime: true });
      expect(await count(db, "select 1 from notifications_outbox where type = $1 and channel = 'browser'", [type]), type).toBe(1);
      expect(await count(db, "select 1 from notifications_outbox where type = $1 and channel = 'in_app'", [type]), type).toBe(1);
    }
    for (const type of ["approval_done", "research_finished", "weekly_lessons"]) {
      const r = await notify(db, { ws, type, subjectId: `s-${type}` });
      expect(r, type).toMatchObject({ ok: true, realtime: false });
      expect(await count(db, "select 1 from notifications_outbox where type = $1 and channel in ('browser', 'email_self')", [type]), type).toBe(0);
    }
    const d = await buildDigest(db, ws, { sinceMs: T0 - DAY, untilMs: T0 + DAY });
    expect(d.counts.research_finished).toBe(1);
    expect(d.counts.weekly_lessons).toBe(1);
  });

  it("there is no single all-off: prefs hold only digest time, zone and also-email-me", async () => {
    // @spec: docs/design/FEATURES.md "Defaults match; no single \"all off\""
    db = await openMemoryDb();
    const cols = (await db.query<{ c: string }>("select column_name as c from information_schema.columns where table_name = 'notif_prefs'")).rows.map((r) => r.c);
    for (const c of ["digest_time", "tz", "also_email_me"]) expect(cols).toContain(c);
    expect(cols.filter((c) => c.search(/off|mute|pause|enabled|disable|silence/i) >= 0)).toEqual([]);
    expect(defaultNotifPrefs("Europe/Berlin")).toMatchObject({ tz: "Europe/Berlin", alsoEmailMe: false });
  });
});

describe("BP-23 the digest (F-S9-04, DB-66)", () => {
  it("the next digest time is the chosen local time in the chosen IANA zone, across a DST change", () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "The digest is one daily summary of counts per type (no bodies) at the chosen local time (IANA zone, DST-safe, DB-66)"
    const ny = { digestTime: "08:30", tz: "America/New_York" };
    // Sat 7 Mar 2026 20:00 UTC → Sun 8 Mar 08:30 EDT (clocks went forward at 02:00) = 12:30 UTC
    expect(nextDigestAt(ny, Date.parse("2026-03-07T20:00:00Z"))).toBe(Date.parse("2026-03-08T12:30:00Z"));
    // Fri 6 Mar 2026 20:00 UTC → Sat 7 Mar 08:30 EST = 13:30 UTC
    expect(nextDigestAt(ny, Date.parse("2026-03-06T20:00:00Z"))).toBe(Date.parse("2026-03-07T13:30:00Z"));
    // exactly at the time → that time; one minute after → tomorrow
    expect(nextDigestAt(ny, Date.parse("2026-12-14T13:30:00Z"))).toBe(Date.parse("2026-12-14T13:30:00Z"));
    expect(nextDigestAt(ny, Date.parse("2026-12-14T13:31:00Z"))).toBe(Date.parse("2026-12-15T13:30:00Z"));
    expect(nextDigestAt({ digestTime: "07:00", tz: "Asia/Kolkata" }, Date.parse("2026-12-14T00:00:00Z"))).toBe(Date.parse("2026-12-14T01:30:00Z"));
  });

  it("the digest shows when the app is open at that time, or at the next open after it, once", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "shown when the app is open at that time or at the next open after it"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    expect((await saveNotifPrefs(db, owner(ws), { digestTime: "08:30", tz: "America/New_York", alsoEmailMe: false, idempotencyId: key() })).ok).toBe(true);
    await notify(db, { ws, type: "research_finished", subjectId: "a1" });
    const due = Date.parse("2026-12-14T13:30:00Z");
    expect(await digestToShow(db, ws, { nowMs: due - 60_000 })).toBeNull();
    const late = await digestToShow(db, ws, { nowMs: due + 3 * 3_600_000 }); // app opened three hours later
    expect(late).not.toBeNull();
    expect(late!.dueAtMs).toBe(due);
    await markDigestShown(db, ws, { dueAtMs: due });
    expect(await digestToShow(db, ws, { nowMs: due + 4 * 3_600_000 })).toBeNull();
    expect((await digestToShow(db, ws, { nowMs: due + DAY }))!.dueAtMs).toBe(due + DAY);
  });

  it("saving digest prefs writes notif_prefs for the membership and an audit row; a bad zone is refused", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "notif_prefs (digest time, IANA zone from the browser, also-email-me flag; one row per membership)"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const before = await count(db, "select 1 from audit_log");
    expect((await saveNotifPrefs(db, owner(ws), { digestTime: "18:00", tz: "Europe/London", alsoEmailMe: true, idempotencyId: key() })).ok).toBe(true);
    expect(await readNotifPrefs(db, ws)).toEqual({ digestTime: "18:00", tz: "Europe/London", alsoEmailMe: true });
    expect(await count(db, "select 1 from notif_prefs")).toBe(1);
    expect(await count(db, "select 1 from audit_log")).toBe(before + 1);
    const bad = await saveNotifPrefs(db, owner(ws), { digestTime: "18:00", tz: "Mars/Olympus", alsoEmailMe: true, idempotencyId: key() });
    expect(bad.ok).toBe(false);
    const badTime = await saveNotifPrefs(db, owner(ws), { digestTime: "25:61", tz: "Europe/London", alsoEmailMe: true, idempotencyId: key() });
    expect(badTime.ok).toBe(false);
    expect(await readNotifPrefs(db, ws)).toEqual({ digestTime: "18:00", tz: "Europe/London", alsoEmailMe: true });
  });
});

describe("BP-23 no bodies, only the founder (F-S9-04, D116)", () => {
  it("no notification row or digest carries a draft or reply body", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Given any notification, in the app or emailed Then it contains no draft or reply body and is addressed only to the signed-in founder (F-S9-04, D116)"
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const body = (await db.query<{ body: string }>("select body from message_bodies limit 1")).rows[0].body;
    await notify(db, { ws: s.ws, type: "positive_reply", subjectId: s.personId });
    await notify(db, { ws: s.ws, type: "research_finished", subjectId: s.accountId });
    const payloads = (await db.query<{ p: string }>("select payload::text as p from notifications_outbox")).rows.map((r) => r.p).join("\n");
    for (const piece of body.split(/\n+/).filter((x) => x.length > 30)) expect(payloads).not.toContain(piece.slice(0, 30));
    const d = await buildDigest(db, s.ws, { sinceMs: T0 - 365 * DAY, untilMs: T0 + 365 * DAY });
    for (const piece of body.split(/\n+/).filter((x) => x.length > 30)) expect(d.text).not.toContain(piece.slice(0, 30));
  });

  it("the emailed digest goes only to the signed-in founder, and only when also-email-me is on", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "optionally emailed to the founder's own address"
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const prospect = (await db.query<{ email: string }>("select email from people where id = $1", [s.personId])).rows[0].email;
    await saveNotifPrefs(db, owner(s.ws), { digestTime: "08:30", tz: "America/New_York", alsoEmailMe: false, idempotencyId: key() });
    await notify(db, { ws: s.ws, type: "research_finished", subjectId: s.accountId });
    const gmail = fakeGmail();
    const off = await emailDigest(db, { ws: s.ws, signedInEmail: FOUNDER_EMAIL, to: FOUNDER_EMAIL, gmail, nowMs: T0 });
    expect(off.ok).toBe(false);
    expect(gmail.sent).toEqual([]);
    await saveNotifPrefs(db, owner(s.ws), { digestTime: "08:30", tz: "America/New_York", alsoEmailMe: true, idempotencyId: key() });
    expect((await emailDigest(db, { ws: s.ws, signedInEmail: FOUNDER_EMAIL, to: "someone@else.example.com", gmail, nowMs: T0 })).ok).toBe(false);
    expect((await emailDigest(db, { ws: s.ws, signedInEmail: prospect, to: prospect, gmail, nowMs: T0 })).ok).toBe(false);
    expect(gmail.sent).toEqual([]);
    expect((await emailDigest(db, { ws: s.ws, signedInEmail: FOUNDER_EMAIL, to: FOUNDER_EMAIL, gmail, nowMs: T0 })).ok).toBe(true);
    expect(gmail.sent.map((m) => m.to.toLowerCase())).toEqual([FOUNDER_EMAIL]);
    expect(await count(db, "select 1 from sends")).toBe(0);
  });

  it("the route check refuses a write to the notification outbox outside notify(), and passes on src/", () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Given any code path that raises a real-time alert for a type outside the six, or addresses one to anyone but the signed-in founder Then the lint and the sender refuse (F-S9-04, D116)"
    expect(scanNotifyRoutes({ root: ROOT, paths: [fixture("notify-direct-insert.ts")] }).ok).toBe(false);
    expect(scanNotifyRoutes({ root: ROOT }).violations).toEqual([]);
  });
});
