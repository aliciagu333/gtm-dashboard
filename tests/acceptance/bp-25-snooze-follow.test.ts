// BP-25 tests-first (tests-ahead draft): Snooze until a signal or a date, and Follow
// (F-S2-10, F-S2-15, D582). Snooze is offered only before approval and blocks approval while it
// lasts, so canSend and the sequence state machine are untouched; it returns once at the next
// open after its date or signal, with a visible reason. Follow "now" is an in-app plus a browser
// notification, "digest" joins BP-23's digest; neither ever emails.
//
// Module API these tests fix for the builder:
//   @/lib/accounts/snooze
//     snoozeAccount(db, ctx, { accountId, until: { date: ISO } | "signal", idempotencyId, nowMs })
//       -> ActionResult<{ message }> ("Snoozed until …"); only universe, watch, queued, awaiting_owner,
//          otherwise code "not_snoozable"; audit row
//     bringBackNow(db, ctx, { accountId, idempotencyId }) -> ActionResult (ACCT.unsnooze; audit row)
//     wakeSnoozed(db, ws, { nowMs }) -> { accountId, reason: "date" | "signal", text }[]
//       (runs at every open and after each refresh; each snooze returns once)
//   @/lib/accounts/follow
//     followAccount(db, ctx, { accountId, timing: "now" | "digest", idempotencyId }) -> ActionResult (one row per account)
//     stopFollowing(db, ctx, { accountId, idempotencyId }) -> ActionResult (row removed)
//   @/lib/research/signals
//     signalArrived(db, ws, { accountId, sourceId, nowMs }) -> { follow: "now" | "digest" | null, woke: boolean }
//       A "new signal" is a dated source with sources.signal set, published after the snooze began.
//       The refresher (refreshWatchList) calls it for every new source it stores.
//     Notifications go through BP-23's notify() with type "followed_signal": "now" writes in_app and
//     browser rows only (never email_self, even with also-email-me on); "digest" writes neither and
//     is counted in buildDigest.
//   Approval while snoozed: BP-09's approveSequence is refused with code "snoozed"; bulk holds the
//   account back with HOLD_LABELS.snoozed.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { DAY, NOW, ZONE, addWatch, count, forceStatus, isoAt, key, newSignal, seedWorkspace, addAccount } from "../support/research-extras";
import { approverCtx, seedEligible } from "../support/approval";
import { snoozeAccount, bringBackNow, wakeSnoozed } from "@/lib/accounts/snooze";
import { followAccount, stopFollowing } from "@/lib/accounts/follow";
import { signalArrived } from "@/lib/research/signals";
import { refreshWatchList } from "@/lib/research/watchlist";
import { approveSequence } from "@/lib/approval/approve";
import { openBulkSummary } from "@/lib/approval/bulk";
import { HOLD_LABELS } from "@/lib/approval/rules";
import { buildDigest } from "@/lib/notify/digest";
import { saveNotifPrefs } from "@/lib/notify/prefs";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const owner = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
const domainOf = async (d: Db, accountId: string) => (await d.query<{ domain_norm: string }>("select domain_norm from accounts where id = $1", [accountId])).rows[0].domain_norm;

describe("BP-25 Snooze (F-S2-10, D582)", () => {
  it("snoozing until a date says so, writes the date and an audit row", async () => {
    // @spec: prompts/BP-25-research-extras.md "| ACCT.snooze | \"Snooze\" (until a new signal / until a date) | Owner | Account page | Picks an option | \"Snoozed until …\"; leaves the queue | accounts.snoozed_until or signal rule; audit row | – |"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const id = await addWatch(db, ctx, "later.example", 2);
    const audits = await count(db, "select 1 from audit_log");
    const r = await snoozeAccount(db, ctx, { accountId: id, until: { date: isoAt(NOW + 14 * DAY) }, idempotencyId: key(), nowMs: NOW });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data!.message).toMatch(/^Snoozed until /);
    const row = await db.query<{ until: string; sig: boolean }>("select snoozed_until::text as until, snooze_signal as sig from accounts where id = $1", [id]);
    expect(Date.parse(row.rows[0].until)).toBe(NOW + 14 * DAY);
    expect(row.rows[0].sig).toBe(false);
    expect(await count(db, "select 1 from audit_log")).toBe(audits + 1);
  });

  it("is offered only before approval: an account in sequence cannot be snoozed", async () => {
    // @spec: prompts/BP-25-research-extras.md "Snooze is offered only before approval (universe, watch, queued, awaiting_owner) and blocks approval while it lasts"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    for (const status of ["universe", "watch", "queued", "awaiting_owner"]) {
      const id = await addAccount(db, ctx, { domain: `${status}.example` });
      await forceStatus(db, id, status);
      expect((await snoozeAccount(db, ctx, { accountId: id, until: "signal", idempotencyId: key(), nowMs: NOW })).ok, status).toBe(true);
    }
    for (const status of ["approved", "in_sequence", "replied", "meeting"]) {
      const id = await addAccount(db, ctx, { domain: `${status}.example` });
      await forceStatus(db, id, status);
      const r = await snoozeAccount(db, ctx, { accountId: id, until: "signal", idempotencyId: key(), nowMs: NOW });
      expect(r, status).toMatchObject({ ok: false, code: "not_snoozable" });
      expect(await count(db, "select 1 from accounts where id = $1 and (snooze_signal or snoozed_until is not null)", [id])).toBe(0);
    }
  });

  it("blocks single and bulk approval while it lasts; Bring back now lifts it", async () => {
    // @spec: docs/DECISIONS.md "Snooze is offered only before approval and blocks approval while it lasts, so canSend and the sequence state machine are not touched"
    db = await openMemoryDb();
    const s = await seedEligible(db, { domain: "snoozed.example.com" });
    await seedEligible(db, { domain: "awake.example.com" });
    expect((await snoozeAccount(db, owner(s.ws), { accountId: s.accountId, until: "signal", idempotencyId: key(), nowMs: NOW })).ok).toBe(true);
    const single = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: NOW });
    expect(single).toMatchObject({ ok: false, code: "snoozed" });
    const sum = await openBulkSummary(db, approverCtx(s.ws), { nowMs: NOW });
    if (!sum.ok) throw new Error(sum.message);
    expect(sum.data!.eligible.map((e: { company: string }) => e.company)).toEqual(["awake.example.com"]);
    const held = sum.data!.heldBack.find((h: { company: string }) => h.company === "snoozed.example.com");
    expect(held?.label).toBe(HOLD_LABELS.snoozed);
    expect(await count(db, "select 1 from approvals")).toBe(0);

    const audits = await count(db, "select 1 from audit_log");
    expect((await bringBackNow(db, owner(s.ws), { accountId: s.accountId, idempotencyId: key() })).ok).toBe(true);
    expect(await count(db, "select 1 from accounts where id = $1 and (snooze_signal or snoozed_until is not null)", [s.accountId])).toBe(0);
    expect(await count(db, "select 1 from audit_log")).toBe(audits + 1);
    const after = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: NOW });
    expect(after.ok).toBe(true);
  });

  it("a date that passed while the app was closed returns the account once, at the next open, with the reason", async () => {
    // @spec: prompts/BP-25-research-extras.md "a snoozed account whose trigger date passes while the app was closed (it returns at the next open, once)"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const id = await addWatch(db, ctx, "dated.example", 1);
    await snoozeAccount(db, ctx, { accountId: id, until: { date: isoAt(NOW + 3 * DAY) }, idempotencyId: key(), nowMs: NOW });
    expect(await wakeSnoozed(db, ctx.ws, { nowMs: NOW + 2 * DAY })).toEqual([]);
    // the app stays closed past the date; the founder opens it 10 days later
    const back = await wakeSnoozed(db, ctx.ws, { nowMs: NOW + 13 * DAY });
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ accountId: id, reason: "date" });
    expect(back[0].text.length).toBeGreaterThan(0);
    expect(await count(db, "select 1 from accounts where id = $1 and snoozed_until is null and not snooze_signal", [id])).toBe(1);
    expect(await wakeSnoozed(db, ctx.ws, { nowMs: NOW + 13 * DAY + 60_000 })).toEqual([]);
  });

  it("until a signal: only a dated signal source published after the snooze wakes it", async () => {
    // @spec: prompts/BP-25-research-extras.md "\"New signal\" means a dated source with `sources.signal` set and published after the snooze"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const id = await addWatch(db, ctx, "signal.example", 1);
    const domain = await domainOf(db, id);
    await snoozeAccount(db, ctx, { accountId: id, until: "signal", idempotencyId: key(), nowMs: NOW });
    // published before the snooze: not new
    const old = await newSignal(db, ctx.ws, domain, NOW - 5 * DAY);
    expect((await signalArrived(db, ctx.ws, { accountId: id, sourceId: old.sourceId, nowMs: NOW + DAY })).woke).toBe(false);
    expect(await wakeSnoozed(db, ctx.ws, { nowMs: NOW + DAY })).toEqual([]);
    // published after it: the account returns once with the reason
    const fresh = await newSignal(db, ctx.ws, domain, NOW + 2 * DAY, "funding");
    expect((await signalArrived(db, ctx.ws, { accountId: id, sourceId: fresh.sourceId, nowMs: NOW + 3 * DAY })).woke).toBe(true);
    const back = await wakeSnoozed(db, ctx.ws, { nowMs: NOW + 3 * DAY });
    expect(back.map((b) => [b.accountId, b.reason])).toEqual([[id, "signal"]]);
    expect(await wakeSnoozed(db, ctx.ws, { nowMs: NOW + 4 * DAY })).toEqual([]);
  });

  it("the refresher's new signal wakes a signal snooze (the check runs after each refresh)", async () => {
    // @spec: prompts/BP-25-research-extras.md "the check runs at open and after each refresh, and an expired or fired snooze returns the account with a visible reason"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const id = await addWatch(db, ctx, "refreshed.example", 9);
    const domain = await domainOf(db, id);
    await snoozeAccount(db, ctx, { accountId: id, until: "signal", idempotencyId: key(), nowMs: NOW });
    const deps = {
      estimateUsd: 0.004,
      refreshAccount: async (accountId: string) => {
        const s = await newSignal(db!, ctx.ws, domain, NOW + DAY, "hiring");
        return { actualUsd: 0.004, newSourceIds: accountId === id ? [s.sourceId] : [] };
      },
    };
    await refreshWatchList(db, deps, { ws: ctx.ws, nowMs: NOW + 2 * DAY, zone: ZONE });
    expect(await count(db, "select 1 from accounts where id = $1 and not snooze_signal", [id])).toBe(1);
  });
});

describe("BP-25 Follow (F-S2-15, D582)", () => {
  it("Follow saves one row per account; Stop following removes it", async () => {
    // @spec: prompts/BP-25-research-extras.md "| ACCT.unfollow | \"Stop following\" | Owner | Followed account | Presses it | \"Not following\" | Follow row removed | – |"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const id = await addWatch(db, ctx, "followed.example", 2);
    expect((await followAccount(db, ctx, { accountId: id, timing: "now", idempotencyId: key() })).ok).toBe(true);
    expect((await followAccount(db, ctx, { accountId: id, timing: "digest", idempotencyId: key() })).ok).toBe(true);
    const rows = await db.query<{ timing: string }>("select timing from account_follows where account_id = $1", [id]);
    expect(rows.rows).toEqual([{ timing: "digest" }]);
    expect((await stopFollowing(db, ctx, { accountId: id, idempotencyId: key() })).ok).toBe(true);
    expect(await count(db, "select 1 from account_follows")).toBe(0);
    expect(await count(db, "select 1 from audit_log where action like '%follow%'")).toBeGreaterThanOrEqual(2);
  });

  it("follow now: an in-app and a browser notification, never an email, even with also-email-me on", async () => {
    // @spec: prompts/BP-25-research-extras.md "Follow \"immediately\" is an in-app notification plus the browser notification while the app is open"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    expect((await saveNotifPrefs(db, ctx, { digestTime: "08:30", tz: "UTC", alsoEmailMe: true, idempotencyId: key() })).ok).toBe(true);
    const id = await addWatch(db, ctx, "now.example", 2);
    const domain = await domainOf(db, id);
    await followAccount(db, ctx, { accountId: id, timing: "now", idempotencyId: key() });
    const s = await newSignal(db, ctx.ws, domain, NOW + DAY);
    const r = await signalArrived(db, ctx.ws, { accountId: id, sourceId: s.sourceId, nowMs: NOW + DAY });
    expect(r.follow).toBe("now");
    expect(await count(db, "select 1 from notifications_outbox where type = 'followed_signal' and channel = 'in_app'")).toBe(1);
    expect(await count(db, "select 1 from notifications_outbox where type = 'followed_signal' and channel = 'browser'")).toBe(1);
    expect(await count(db, "select 1 from notifications_outbox where channel = 'email_self'")).toBe(0);
    const payloads = (await db.query<{ p: string }>("select payload::text as p from notifications_outbox")).rows.map((x) => x.p).join("\n");
    expect(payloads).not.toContain("raised a new round");
  });

  it("follow in digest: counted in BP-23's digest, with no browser alert and no email", async () => {
    // @spec: prompts/BP-25-research-extras.md "\"digest\" joins BP-23's digest; neither adds an email outside BP-23's fixed real-time list and the digest"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const id = await addWatch(db, ctx, "digest.example", 2);
    const domain = await domainOf(db, id);
    await followAccount(db, ctx, { accountId: id, timing: "digest", idempotencyId: key() });
    const s = await newSignal(db, ctx.ws, domain, NOW + DAY);
    expect((await signalArrived(db, ctx.ws, { accountId: id, sourceId: s.sourceId, nowMs: NOW + DAY })).follow).toBe("digest");
    expect(await count(db, "select 1 from notifications_outbox where channel in ('browser', 'email_self')")).toBe(0);
    const d = await buildDigest(db, ctx.ws, { sinceMs: NOW, untilMs: NOW + 2 * DAY });
    expect(d.counts.followed_signal).toBe(1);
  });

  it("an account nobody follows raises no follow notification", async () => {
    // @spec: docs/design/FEATURES.md "Followed account's new signals appear per the chosen timing"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const id = await addWatch(db, ctx, "quiet.example", 2);
    const s = await newSignal(db, ctx.ws, await domainOf(db, id), NOW + DAY);
    expect((await signalArrived(db, ctx.ws, { accountId: id, sourceId: s.sourceId, nowMs: NOW + DAY })).follow).toBeNull();
    expect(await count(db, "select 1 from notifications_outbox where type = 'followed_signal'")).toBe(0);
  });
});
