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
//
// D586: the approval hold ("blocks single and bulk approval", needs BP-09's approveSequence and
// bulk summary) and the follow notifications (need BP-09's notifications_outbox and BP-23's
// digest and prefs) are BP-25's second part, restored from tests-first c8d7b26 after BP-09 merges.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { DAY, NOW, ZONE, addWatch, count, forceStatus, isoAt, key, newSignal, seedWorkspace, addAccount } from "../support/research-extras";
import { snoozeAccount, bringBackNow, wakeSnoozed } from "@/lib/accounts/snooze";
import { followAccount, stopFollowing } from "@/lib/accounts/follow";
import { signalArrived } from "@/lib/research/signals";
import { refreshWatchList } from "@/lib/research/watchlist";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const domainOf = async (d: Db, accountId: string) => (await d.query<{ domain_norm: string }>("select domain_norm from accounts where id = $1", [accountId])).rows[0].domain_norm;

describe("BP-25 Snooze (F-S2-10, D582)", () => {
  it("snoozing until a date says so, writes the date and an audit row", async () => {
    // @spec: prompts/BP-25-research-extras.md "Snooze (until a new signal or a date)"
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
    // @spec: prompts/BP-25-research-extras.md "Snooze is offered only before approval and blocks approval while it lasts"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    for (const status of ["universe", "watch", "queued", "awaiting_owner"]) {
      const id = await addAccount(db, ctx, { domain: `${status.replace("_", "-")}.example`  /* D588: "_" is not valid in a domain */ });
      await forceStatus(db, id, status);
      expect((await snoozeAccount(db, ctx, { accountId: id, until: "signal", idempotencyId: key(), nowMs: NOW })).ok, status).toBe(true);
    }
    for (const status of ["approved", "in_sequence", "replied", "meeting"]) {
      const id = await addAccount(db, ctx, { domain: `${status.replace("_", "-")}.example`  /* D588: "_" is not valid in a domain */ });
      await forceStatus(db, id, status);
      const r = await snoozeAccount(db, ctx, { accountId: id, until: "signal", idempotencyId: key(), nowMs: NOW });
      expect(r, status).toMatchObject({ ok: false, code: "not_snoozable" });
      expect(await count(db, "select 1 from accounts where id = $1 and (snooze_signal or snoozed_until is not null)", [id])).toBe(0);
    }
  });


  it("Bring back now lifts a snooze with an audit row", async () => {
    // @spec: prompts/BP-25-research-extras.md "Snooze is offered only before approval and blocks approval while it lasts"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const id = await addWatch(db, ctx, "lift.example", 2);
    expect((await snoozeAccount(db, ctx, { accountId: id, until: "signal", idempotencyId: key(), nowMs: NOW })).ok).toBe(true);
    const audits = await count(db, "select 1 from audit_log");
    expect((await bringBackNow(db, ctx, { accountId: id, idempotencyId: key() })).ok).toBe(true);
    expect(await count(db, "select 1 from accounts where id = $1 and (snooze_signal or snoozed_until is not null)", [id])).toBe(0);
    expect(await count(db, "select 1 from audit_log")).toBe(audits + 1);
  });

  it("a date that passed while the app was closed returns the account once, at the next open, with the reason", async () => {
    // @spec: prompts/BP-25-research-extras.md "A snoozed account whose signal or date passed, even while the app was closed, returns once with its reason"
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
    // @spec: prompts/BP-25-research-extras.md ""New signal" = a dated source with `sources.signal` published after the snooze"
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
    // @spec: prompts/BP-25-research-extras.md "checked at open and after each refresh; an expired or fired snooze returns the account once with the reason"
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
    // @spec: prompts/BP-25-research-extras.md "Follow (now or in the digest)"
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



});
