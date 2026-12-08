// Moved from bp-26-followups.test.ts (tests-first d26e19e), tests verbatim: BP-26 part 2 (D596), needs BP-25 (accounts.top_priority_reason) and BP-07/09/11/15/17 tables and seams.
// Listed in tests/ci-exclusions.json needsProvider. Modules not on main yet load through a path tsc
// does not follow (top-level await), so typecheck passes before they exist.
// BP-26 acceptance (tests-first, tests-ahead draft): every reply type gets a sensible next step that
// respects the prospect: not-now (F-S5-05), out-of-office delegate (F-S5-06), no-show (F-S5-07),
// referral (F-S5-08) and re-engagement (F-S5-11), on the `tasks` table (D590) with the timing and
// gate rules of D594. Nothing here sends: every message is a draft needing the Owner's approval.
//
// Module API these tests fix (BP-26):
//   @/lib/followups/not-now   NOT_NOW_DAYS = { min: 30, max: 45, default: 30 }
//                             onNotNowReply(db, { replyId, nowMs }) -> { taskId, created: boolean }   (task kind not_now, source_ref = reply id)
//                             setNotNowDate(db, ctx, { taskId, dueAtMs, idempotencyId, nowMs }) -> ActionResult
//   @/lib/followups/recontact checkRecontact(db, { accountId, nowMs })
//                               -> { ok: true, signalSourceId } | { ok: false, code: "not_now_window" | "no_signal" | "too_soon" | "suppressed", reason }
//                             recordRecontact(db, ctx, { accountId, signalSourceId, idempotencyId, nowMs }) -> ActionResult (uses the window's one touch)
//   @/lib/followups/ooo-delegate findDelegate(text) -> { name, email } | null   (code only, no AI)
//                             onOutOfOffice(db, { replyId, nowMs }) -> { taskId: string | null, delegate }
//                             confirmDelegate(db, ctx, { taskId, idempotencyId, nowMs }) -> ActionResult<{ personId }>
//   @/lib/followups/no-show   NO_SHOW_SCAN_PERIOD_MS (<= 1 hour); runNoShowScan(db, { ws, nowMs, founderZone }) -> { created: number, tasks: Array<{ taskId, slotsMs: [number, number] }> }
//                             (task kind no_show_slots, source_ref = meeting id, tasks.draft_id = a draft with 2 slots within 48 h, D595)
//   @/lib/followups/referral  acceptReferral(db, ctx, { replyId, name, email, permissionAsked, idempotencyId, nowMs }) -> ActionResult<{ accountId, personId }>
//   @/lib/followups/re-engage reEngage(db, ctx, { accountId, idempotencyId, nowMs }) -> ActionResult
//   BP-15 (tests-ahead/bp-15) keeps pausing out-of-office to return + 2 days; BP-25 owns accounts.top_priority_reason.
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { openMemoryDb, type Db } from "../support/db";
import {
  DAY,
  FOUNDER_ZONE,
  HOUR,
  MIN,
  T0,
  auditCount,
  count,
  draftForTask,
  idem,
  inWorkHours,
  ownerCtx,
  seedAccount,
  seedLostAt,
  seedMeeting,
  seedReply,
  seedSignal,
  seedSteps,
  stepStatuses,
  suppress,
  tasks,
  wallParts,
} from "../support/bp26";
import { listAccounts, markNoShow } from "../support/seams-bp26.post";
const { NOT_NOW_DAYS, onNotNowReply, setNotNowDate } = (await import(/* @vite-ignore */ "../../src/lib/followups/" + "not-now")) as any;
const { checkRecontact, recordRecontact } = (await import(/* @vite-ignore */ "../../src/lib/followups/" + "recontact")) as any;
const { findDelegate, onOutOfOffice, confirmDelegate } = (await import(/* @vite-ignore */ "../../src/lib/followups/" + "ooo-delegate")) as any;
const { NO_SHOW_SCAN_PERIOD_MS, runNoShowScan } = (await import(/* @vite-ignore */ "../../src/lib/followups/" + "no-show")) as any;
const { acceptReferral } = (await import(/* @vite-ignore */ "../../src/lib/followups/" + "referral")) as any;
const { reEngage } = (await import(/* @vite-ignore */ "../../src/lib/followups/" + "re-engage")) as any;

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-26 not-now (F-S5-05)", () => {
  it("a not-now reply makes one dated task 30 days out (window 30–45); a re-run makes no second task", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Not-now: a task with a 30–45 day window (default 30)"
    expect(NOT_NOW_DAYS).toEqual({ min: 30, max: 45, default: 30 });
    db = await openMemoryDb();
    const w = await seedAccount(db, { status: "replied" });
    const replyId = await seedReply(db, w, { text: "Not right now, maybe next quarter.", intent: "not_now" });
    const a = await onNotNowReply(db, { replyId, nowMs: T0 });
    const b = await onNotNowReply(db, { replyId, nowMs: T0 + HOUR });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    const t = await tasks(db, "not_now");
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ account_id: w.accountId, person_id: w.people[0].id, source_ref: replyId, status: "open" });
    expect(t[0].due_at_ms).toBe(T0 + 30 * DAY);
  });

  it("the Owner can move the date inside 30–45 days only", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Not-now: a task with a 30–45 day window (default 30)"
    db = await openMemoryDb();
    const w = await seedAccount(db, { status: "replied" });
    const replyId = await seedReply(db, w, { text: "Ping me later.", intent: "not_now" });
    const { taskId } = await onNotNowReply(db, { replyId, nowMs: T0 });
    for (const d of [29, 46]) {
      expect((await setNotNowDate(db, ownerCtx(w.ws), { taskId, dueAtMs: T0 + d * DAY, idempotencyId: idem("d"), nowMs: T0 })).ok).toBe(false);
    }
    expect((await setNotNowDate(db, ownerCtx(w.ws), { taskId, dueAtMs: T0 + 45 * DAY, idempotencyId: idem("d"), nowMs: T0 })).ok).toBe(true);
    expect((await tasks(db, "not_now"))[0].due_at_ms).toBe(T0 + 45 * DAY);
    expect(await auditCount(db, "task.%")).toBeGreaterThanOrEqual(1);
  });

  it("inside the window re-contact is refused; a new funding round a week later allows it once, a second signal in the same window does not", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "re-contact only on a new dated signal, once per window"
    db = await openMemoryDb();
    const w = await seedAccount(db, { status: "replied" });
    await seedSignal(db, w, { publishedAtMs: T0 - 20 * DAY }); // an OLD signal never counts
    const replyId = await seedReply(db, w, { text: "Not now.", intent: "not_now" });
    await onNotNowReply(db, { replyId, nowMs: T0 });
    const refused = await checkRecontact(db, { accountId: w.accountId, nowMs: T0 + 3 * DAY });
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.code).toBe("not_now_window");
      expect(refused.reason.length).toBeGreaterThan(0);
    }
    const funding = await seedSignal(db, w, { kind: "funding", publishedAtMs: T0 + 7 * DAY });
    const allowed = await checkRecontact(db, { accountId: w.accountId, nowMs: T0 + 7 * DAY + HOUR });
    expect(allowed).toMatchObject({ ok: true, signalSourceId: funding });
    expect((await recordRecontact(db, ownerCtx(w.ws), { accountId: w.accountId, signalSourceId: funding, idempotencyId: idem("rc"), nowMs: T0 + 7 * DAY + HOUR })).ok).toBe(true);
    await seedSignal(db, w, { kind: "hiring", publishedAtMs: T0 + 12 * DAY });
    const again = await checkRecontact(db, { accountId: w.accountId, nowMs: T0 + 12 * DAY + HOUR });
    expect(again.ok).toBe(false);
  });

  it("a suppressed person is never re-contacted, whatever the signal", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Re-contact happens only on a new dated signal and never to a suppressed person (GC-C5)."
    db = await openMemoryDb();
    const w = await seedAccount(db, { status: "replied" });
    const replyId = await seedReply(db, w, { text: "Not now.", intent: "not_now" });
    await onNotNowReply(db, { replyId, nowMs: T0 });
    await suppress(db, w.ws, w.people[0].email);
    await seedSignal(db, w, { publishedAtMs: T0 + 7 * DAY });
    const r = await checkRecontact(db, { accountId: w.accountId, nowMs: T0 + 8 * DAY });
    expect(r).toMatchObject({ ok: false, code: "suppressed" });
  });
});

describe("BP-26 out-of-office delegate (F-S5-06)", () => {
  const OOO = "I'm out of the office until Monday 14 December with limited access to email. For anything urgent please contact Sam Ortiz at sam.ortiz@brightwell.example.com.";

  it("finds the delegate by code; an out-of-office without one names nobody", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "this adds the delegate as a suggestion only, created after the Owner confirms, suppression checked"
    expect(findDelegate(OOO)).toEqual({ name: "Sam Ortiz", email: "sam.ortiz@brightwell.example.com" });
    expect(findDelegate("I'm away until Monday with no access to email.")).toBeNull();
    const src = readFileSync(path.join(ROOT, "src", "lib", "followups", "ooo-delegate.ts"), "utf8");
    expect(src).not.toMatch(/@\/lib\/ai\/|anthropic/i);
  });

  it("the sequence pauses to the return date and the delegate is suggested, not created and not emailed", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Out-of-office pauses to the return date and suggests the delegate"
    db = await openMemoryDb();
    const w = await seedAccount(db);
    await seedSteps(db, w, ["sent", "scheduled"]);
    const replyId = await seedReply(db, w, { text: OOO, intent: "out_of_office", auto: true });
    const people0 = await count(db, "select 1 from people");
    const r = await onOutOfOffice(db, { replyId, nowMs: T0 });
    expect(r.delegate).toEqual({ name: "Sam Ortiz", email: "sam.ortiz@brightwell.example.com" });
    expect(r.taskId).toBeTruthy();
    expect(await count(db, "select 1 from people")).toBe(people0);
    expect(await count(db, "select 1 from sends")).toBe(0);
    const t = await tasks(db, "ooo_delegate");
    expect(t).toHaveLength(1);
    expect((await stepStatuses(db, w.people[0].id))[1]).not.toBe("scheduled"); // paused (BP-15: return + 2 days)
    expect(await onOutOfOffice(db, { replyId, nowMs: T0 + HOUR })).toMatchObject({ taskId: t[0].id }); // idempotent
    expect(await tasks(db, "ooo_delegate")).toHaveLength(1);
  });

  it("an out-of-office label without auto-reply headers is a human reply: the account stops, it is not just paused (GC-C2 re-test)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Out-of-office: BP-15 pauses"
    db = await openMemoryDb();
    const w = await seedAccount(db);
    await seedSteps(db, w, ["sent", "scheduled"]);
    const replyId = await seedReply(db, w, { text: OOO, intent: "out_of_office", auto: false });
    await onOutOfOffice(db, { replyId, nowMs: T0 });
    expect((await stepStatuses(db, w.people[0].id))[1]).toBe("cancelled");
  });

  it("confirming adds the people row with an audit row; a suppressed delegate is refused with the reason and nothing is created", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "an out-of-office delegate is suggested, never created without the Owner's confirmation"
    db = await openMemoryDb();
    const w = await seedAccount(db);
    const replyId = await seedReply(db, w, { text: OOO, intent: "out_of_office", auto: true });
    const { taskId } = await onOutOfOffice(db, { replyId, nowMs: T0 });
    const ok = await confirmDelegate(db, ownerCtx(w.ws), { taskId: taskId!, idempotencyId: idem("del"), nowMs: T0 });
    expect(ok.ok).toBe(true);
    expect(await count(db, "select 1 from people where email = 'sam.ortiz@brightwell.example.com' and account_id = $1", [w.accountId])).toBe(1);
    expect(await auditCount(db, "%delegate%")).toBeGreaterThanOrEqual(1);

    await db.close();
    db = await openMemoryDb();
    const w2 = await seedAccount(db);
    const reply2 = await seedReply(db, w2, { text: OOO, intent: "out_of_office", auto: true });
    await suppress(db, w2.ws, "sam.ortiz@brightwell.example.com");
    const t2 = await onOutOfOffice(db, { replyId: reply2, nowMs: T0 });
    if (t2.taskId) {
      const no = await confirmDelegate(db, ownerCtx(w2.ws), { taskId: t2.taskId, idempotencyId: idem("del"), nowMs: T0 });
      expect(no.ok).toBe(false);
      if (!no.ok) expect(no.message).toMatch(/opted out|do-not-contact|suppress/i);
    }
    expect(await count(db, "select 1 from people where email = 'sam.ortiz@brightwell.example.com'")).toBe(0);
  });
});

describe("BP-26 no-show (F-S5-07)", () => {
  const PROSPECT_ZONE = "America/New_York";

  it("a missed meeting gets a task within 1 hour while the app is open, with a draft of 2 new slots within 48 hours needing approval; a re-run makes no second task", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "within 1 hour of the missed start while the app is open, otherwise at next open before any send (JOB-44); re-run makes no second task"
    expect(NO_SHOW_SCAN_PERIOD_MS).toBeLessThanOrEqual(HOUR);
    db = await openMemoryDb();
    const w = await seedAccount(db, { status: "meeting", people: [{ timeZone: PROSPECT_ZONE }] });
    const start = T0 - 30 * MIN;
    const meetingId = await seedMeeting(db, w, { startsAtMs: start });
    expect((await markNoShow(db, ownerCtx(w.ws), { meetingId, nowMs: T0 })).ok).toBe(true);
    const r = await runNoShowScan(db, { ws: w.ws, nowMs: T0 + 20 * MIN, founderZone: FOUNDER_ZONE });
    expect(r.created).toBe(1);
    const [t] = await tasks(db, "no_show_slots");
    expect(t).toMatchObject({ account_id: w.accountId, person_id: w.people[0].id, source_ref: meetingId });
    const d = await draftForTask(db, t.id);
    expect(d).not.toBeNull();
    expect(d!.approvals).toBe(0); // a draft needing approval: nothing sends
    expect(await count(db, "select 1 from sends")).toBe(0);
    expect((await runNoShowScan(db, { ws: w.ws, nowMs: T0 + 80 * MIN, founderZone: FOUNDER_ZONE })).created).toBe(0);
    expect(await tasks(db, "no_show_slots")).toHaveLength(1);
  });

  it("the 2 offered slots fall within 48 hours, in the prospect's work hours, written in their zone", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "No-show: a task plus a draft offering 2 new slots within 48 hours, for approval"
    db = await openMemoryDb();
    const w = await seedAccount(db, { status: "meeting", people: [{ timeZone: PROSPECT_ZONE }] });
    const meetingId = await seedMeeting(db, w, { startsAtMs: T0 - HOUR });
    await markNoShow(db, ownerCtx(w.ws), { meetingId, nowMs: T0 });
    const r = await runNoShowScan(db, { ws: w.ws, nowMs: T0, founderZone: FOUNDER_ZONE });
    const [t] = await tasks(db, "no_show_slots");
    expect(r.tasks.map((x: { taskId: string }) => x.taskId)).toEqual([t.id]);
    const slots: number[] = r.tasks[0].slotsMs;
    expect(slots).toHaveLength(2);
    for (const s of slots) {
      expect(s).toBeGreaterThan(T0);
      expect(s).toBeLessThanOrEqual(T0 + 48 * HOUR);
      expect(inWorkHours(s, PROSPECT_ZONE)).toBe(true);
    }
    const body = (await draftForTask(db, t.id))!.body;
    for (const s of slots) expect(body).toContain(wallParts(s, PROSPECT_ZONE).weekday);
  });
});

describe("BP-26 referral (F-S5-08)", () => {
  it("the referred person becomes a top-priority account the same day and appears at the top of Accounts", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "a referral tops Accounts the same day"
    db = await openMemoryDb();
    const other = await seedAccount(db, { name: "Already Strong", domain: "strong.example.com", status: "watch" });
    const w = await seedAccount(db, { status: "replied" });
    const replyId = await seedReply(db, w, { text: "Not me, but talk to Jo Kim at Northwind, jo@northwind.example.com.", intent: "referral" });
    const r = await acceptReferral(db, ownerCtx(w.ws), { replyId, name: "Jo Kim", email: "jo@northwind.example.com", permissionAsked: true, idempotencyId: idem("ref"), nowMs: T0 });
    expect(r.ok).toBe(true);
    const acc = await db.query<{ id: string; reason: string; same_day: boolean }>(
      "select a.id, a.top_priority_reason as reason, (a.top_priority_at::date = to_timestamp($1::double precision / 1000)::date) as same_day from accounts a join people p on p.account_id = a.id where p.email = 'jo@northwind.example.com'",
      [T0],
    );
    expect(acc.rows).toHaveLength(1);
    expect(acc.rows[0].reason).toBe("referral");
    expect(acc.rows[0].same_day).toBe(true);
    const { rows } = await listAccounts(db, w.ws);
    expect(rows[0].accountId).toBe(acc.rows[0].id);
    expect(rows.map((x: { accountId: string }) => x.accountId)).toContain(other.accountId);
    expect(await auditCount(db, "referral.%")).toBeGreaterThanOrEqual(1);
  });

  it("permission must have been asked first; without it nothing is created", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Referral: thank, ask permission, referred person becomes a top-priority account the same day (`top_priority_reason = referral`)"
    db = await openMemoryDb();
    const w = await seedAccount(db, { status: "replied" });
    const replyId = await seedReply(db, w, { text: "Talk to Jo Kim, jo@northwind.example.com.", intent: "referral" });
    const accounts0 = await count(db, "select 1 from accounts");
    const r = await acceptReferral(db, ownerCtx(w.ws), { replyId, name: "Jo Kim", email: "jo@northwind.example.com", permissionAsked: false, idempotencyId: idem("ref"), nowMs: T0 });
    expect(r.ok).toBe(false);
    expect(await count(db, "select 1 from accounts")).toBe(accounts0);
  });

  it("a referred person already suppressed is refused with the reason and nothing is created", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "a suppressed referral is refused with the reason"
    db = await openMemoryDb();
    const w = await seedAccount(db, { status: "replied" });
    const replyId = await seedReply(db, w, { text: "Talk to Jo Kim, jo@northwind.example.com.", intent: "referral" });
    await suppress(db, w.ws, "jo@northwind.example.com");
    const accounts0 = await count(db, "select 1 from accounts");
    const people0 = await count(db, "select 1 from people");
    const r = await acceptReferral(db, ownerCtx(w.ws), { replyId, name: "Jo Kim", email: "jo@northwind.example.com", permissionAsked: true, idempotencyId: idem("ref"), nowMs: T0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/opted out|do-not-contact|suppress/i);
    expect(await count(db, "select 1 from accounts")).toBe(accounts0);
    expect(await count(db, "select 1 from people")).toBe(people0);
    expect(await tasks(db, "referral")).toHaveLength(0);
  });
});

describe("BP-26 re-engagement (F-S5-11, GC-C5)", () => {
  it("a closed-lost account re-enters watch only with a dated new signal at least 90 days on, with the reason in history and an audit row", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "closed-lost re-enters only with a dated signal at least 90 days on, never if suppressed"
    db = await openMemoryDb();
    const w = await seedAccount(db, { status: "opportunity" });
    const lostAt = T0 - 120 * DAY;
    await seedLostAt(db, w, lostAt);
    const now = T0;
    const none = await reEngage(db, ownerCtx(w.ws), { accountId: w.accountId, idempotencyId: idem("re"), nowMs: now });
    expect(none.ok).toBe(false); // no dated signal
    await seedSignal(db, w, { publishedAtMs: lostAt + 30 * DAY }); // dated, but inside 90 days of the loss
    expect((await reEngage(db, ownerCtx(w.ws), { accountId: w.accountId, idempotencyId: idem("re"), nowMs: now })).ok).toBe(false);
    const sig = await seedSignal(db, w, { kind: "launch", publishedAtMs: lostAt + 100 * DAY });
    const ok = await reEngage(db, ownerCtx(w.ws), { accountId: w.accountId, idempotencyId: idem("re"), nowMs: now });
    expect(ok.ok).toBe(true);
    expect((await db.query<{ status: string }>("select status from accounts where id = $1", [w.accountId])).rows[0].status).toBe("watch");
    const h = await db.query<{ reason: string }>("select reason from account_status_history where account_id = $1 and \"from\" = 'lost' and \"to\" = 'watch'", [w.accountId]);
    expect(h.rows).toHaveLength(1);
    expect(h.rows[0].reason.length).toBeGreaterThan(0);
    expect(await auditCount(db, "%reengage%")).toBeGreaterThanOrEqual(1);
    expect(sig).toBeTruthy();
  });

  it("a finished sequence follows the same rule; a suppressed contact is never re-engaged", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Re-engagement: closed-lost or finished sequences, new dated signal only, at least 90 days, never if suppressed"
    db = await openMemoryDb();
    const w = await seedAccount(db);
    await seedSteps(db, w, ["sent", "sent"]);
    await seedLostAt(db, w, T0 - 100 * DAY, "ended");
    await seedSignal(db, w, { publishedAtMs: T0 - 2 * DAY });
    await suppress(db, w.ws, w.people[0].email);
    const r = await reEngage(db, ownerCtx(w.ws), { accountId: w.accountId, idempotencyId: idem("re"), nowMs: T0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/opted out|do-not-contact|suppress/i);
    expect((await db.query<{ status: string }>("select status from accounts where id = $1", [w.accountId])).rows[0].status).not.toBe("watch");
  });

  it("the 30–45 day not-now window and the 90-day rule are separate checks and both must pass", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "the 30–45 day and 90-day checks are separate and both must pass"
    db = await openMemoryDb();
    const w = await seedAccount(db, { status: "opportunity" });
    const lostAt = T0 - 200 * DAY;
    await seedLostAt(db, w, lostAt);
    await seedSignal(db, w, { publishedAtMs: T0 - 15 * DAY }); // passes the 90-day rule, but predates the not-now reply
    const replyId = await seedReply(db, w, { text: "Not now.", intent: "not_now", receivedAtMs: T0 - 10 * DAY });
    await onNotNowReply(db, { replyId, nowMs: T0 - 10 * DAY }); // ...but a not-now window is open
    const r = await checkRecontact(db, { accountId: w.accountId, nowMs: T0 });
    expect(r).toMatchObject({ ok: false });
    expect((await reEngage(db, ownerCtx(w.ws), { accountId: w.accountId, idempotencyId: idem("re"), nowMs: T0 })).ok).toBe(false);
  });
});
