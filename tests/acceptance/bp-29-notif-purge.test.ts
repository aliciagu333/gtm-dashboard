// BP-29 acceptance: notification toggles on BP-23's notif_prefs value (F-S9-04, D621) and the
// 12-month retention purge (F-S9-08, GC-G4, D623) through BP-23's erase_person() and erasure_log.
//
// Seams (D624):
//   @/lib/notify/prefs     NOTIF_TYPES, SAFETY_TYPES, NOTIF_DEFAULTS; readPrefs(db, { ws });
//                          savePrefs(db, ctx, { types?, pauseRealtime?, nowMs }); routeFor(prefs, type, nowMs) -> "realtime" | "digest"
//   @/lib/retention/purge  runRetentionPurge(db, { ws, nowMs }) -> { order, removed, cancelled: { stepId, reason }[], batches };
//                          lastPurge(db, { ws }) -> { atMs, removed } | null
//   @/lib/privacy/erasure  readErasureLog(db, { ws }); replayErasureLog(db, { ws, entries }) (BP-23)
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, snapshot, reopen, type Db } from "../support/db";
import { T0, DAY, MONTH, count, ownerCtx, wsOf, seedPerson, seedScheduledStep, seedHumanReply, seedMeeting, seedOpenDeal, seedManyPeople } from "../support/later";
import { NOTIF_TYPES, SAFETY_TYPES, NOTIF_DEFAULTS, readPrefs, savePrefs, routeFor } from "@/lib/notify/prefs";
import { runRetentionPurge, lastPurge } from "@/lib/retention/purge";
import { readErasureLog, replayErasureLog } from "@/lib/privacy/erasure";

const dbs: Db[] = [];
const track = (d: Db) => (dbs.push(d), d);
afterEach(async () => {
  while (dbs.length) await dbs.pop()?.close();
});

describe("notification toggles (F-S9-04, D621)", () => {
  // @spec: prompts/BP-29-extras-selfhost-purge.md "Given notification toggles Then defaults match and safety alerts can't all be turned off (F-S9-04)."
  it("defaults: real-time only for the F-S9-04 list; safety alerts cannot be turned off, nor everything", async () => {
    expect([...SAFETY_TYPES].sort()).toEqual(["bounce_spike", "opt_out", "safety_pause", "send_failure"]);
    const realtime = Object.entries(NOTIF_DEFAULTS).filter(([, on]) => on).map(([k]) => k).sort();
    expect(realtime).toEqual(["bounce_spike", "meeting_booked", "meeting_changed", "meeting_soon", "opt_out", "positive_reply", "safety_pause", "send_failure"]);
    for (const t of NOTIF_TYPES) expect(t in NOTIF_DEFAULTS, t).toBe(true);
    const db = track(await openMemoryDb());
    const ws = await wsOf(db);
    expect((await readPrefs(db, { ws })).types).toEqual(NOTIF_DEFAULTS);
    const audits = await count(db, "select * from audit_log");
    expect((await savePrefs(db, ownerCtx(ws), { types: { meeting_soon: false }, nowMs: T0 })).ok).toBe(true);
    expect((await readPrefs(db, { ws })).types.meeting_soon).toBe(false);
    expect(await count(db, "select * from audit_log")).toBe(audits + 1);
    for (const t of SAFETY_TYPES) {
      expect(await savePrefs(db, ownerCtx(ws), { types: { [t]: false }, nowMs: T0 }), t).toMatchObject({ ok: false });
    }
    const allOff = Object.fromEntries(NOTIF_TYPES.map((t: string) => [t, false]));
    expect(await savePrefs(db, ownerCtx(ws), { types: allOff, nowMs: T0 })).toMatchObject({ ok: false });
    for (const t of SAFETY_TYPES) expect((await readPrefs(db, { ws })).types[t], t).toBe(true);
    await db.query("update notif_prefs set value = value || '{\"types\": {\"made_up_type\": false}}'::jsonb");
    expect((await readPrefs(db, { ws })).types.positive_reply).toBe(true);
  });

  // @spec: prompts/BP-29-extras-selfhost-purge.md "the pause moves only non-safety items into the digest and ends by itself."
  it("pause real-time moves only non-safety items to the digest and ends by itself", async () => {
    const db = track(await openMemoryDb());
    const ws = await wsOf(db);
    expect((await savePrefs(db, ownerCtx(ws), { pauseRealtime: true, nowMs: T0 })).ok).toBe(true);
    const prefs = await readPrefs(db, { ws });
    expect(prefs.pauseRealtimeUntilMs).toBeGreaterThan(T0);
    expect(prefs.pauseRealtimeUntilMs).toBeLessThanOrEqual(T0 + DAY);
    expect(routeFor(prefs, "positive_reply", T0 + 1000)).toBe("digest");
    for (const t of SAFETY_TYPES) expect(routeFor(prefs, t, T0 + 1000), t).toBe("realtime");
    expect(routeFor(prefs, "positive_reply", (prefs.pauseRealtimeUntilMs as number) + 1)).toBe("realtime");
  });
});

describe("12-month retention purge (F-S9-08, GC-G4, D623)", () => {
  // @spec: prompts/BP-29-extras-selfhost-purge.md "Given unengaged people first collected over 12 months ago When the app opens Then the purge removes them while suppression and audit rows remain, a scheduled step for a purged person is cancelled with the reason shown, and a person with a reply, meeting or open deal in the last 12 months is kept without their clock being reset (F-S9-08, GC-G4)."
  it("removes the unengaged over 12 months; keeps the engaged and the recent; cancels their step first; suppression and audit stay", async () => {
    const db = track(await openMemoryDb());
    const ws = await wsOf(db);
    const old = T0 - 13 * MONTH;
    const gone = await seedPerson(db, { firstCollectedMs: old, name: "Gone Person" });
    const goneWithStep = await seedPerson(db, { firstCollectedMs: old, name: "Gone Stepped" });
    const step = await seedScheduledStep(db, goneWithStep);
    const replied = await seedPerson(db, { firstCollectedMs: old });
    await seedHumanReply(db, replied, T0 - 2 * MONTH);
    const met = await seedPerson(db, { firstCollectedMs: old });
    await seedMeeting(db, met, T0 - 3 * MONTH);
    const dealt = await seedPerson(db, { firstCollectedMs: old });
    await seedOpenDeal(db, dealt);
    const recent = await seedPerson(db, { firstCollectedMs: T0 - 11 * MONTH });
    await db.query("insert into suppression_global (email_hash, domain_hash, reason, first_seen_at) values ('h-gone', null, 'unsubscribe_link', to_timestamp($1 / 1000.0))", [old]);
    const audits = await count(db, "select * from audit_log");

    const r = await runRetentionPurge(db, { ws, nowMs: T0 });
    expect(r.order).toEqual(["overdue_sends", "cancel_steps", "erase"]);
    expect(r.removed).toBe(2);
    expect(r.cancelled).toEqual([{ stepId: step.stepId, reason: "data retention" }]);
    const left = (await db.query<{ id: string }>("select id from people order by id")).rows.map((x) => x.id).sort();
    expect(left).toEqual([replied.personId, met.personId, dealt.personId, recent.personId].sort());
    expect(await count(db, "select * from sequence_steps where status in ('scheduled', 'approved')")).toBe(0);
    expect(await count(db, "select * from suppression_global")).toBe(1);
    expect(await count(db, "select * from audit_log")).toBeGreaterThan(audits);
    const auditText = JSON.stringify((await db.query("select * from audit_log")).rows);
    expect(auditText).not.toMatch(/Gone Person|Gone Stepped/);
    expect(auditText).not.toContain(gone.email);
    const clock = await db.query<{ ms: number }>("select extract(epoch from first_collected_at) * 1000 as ms from people where id = $1", [replied.personId]);
    expect(Number(clock.rows[0].ms)).toBe(old);
    expect(await count(db, "select * from erasure_log")).toBe(2);
    expect(await lastPurge(db, { ws })).toEqual({ atMs: T0, removed: 2 });
    const again = await runRetentionPurge(db, { ws, nowMs: T0 + DAY });
    expect(again.removed).toBe(0);
    expect(await count(db, "select * from erasure_log")).toBe(2);
  });

  // @spec: prompts/BP-29-extras-selfhost-purge.md "in batches of 200 per transaction, resumable and idempotent"
  it("450 due people go in 3 batches of at most 200; a laptop closed for a month just runs it at the next open", async () => {
    const db = track(await openMemoryDb());
    const ws = await wsOf(db);
    await seedManyPeople(db, 450, T0 - 14 * MONTH);
    const r = await runRetentionPurge(db, { ws, nowMs: T0 + MONTH });
    expect(r).toMatchObject({ removed: 450, batches: 3 });
    expect(await count(db, "select * from people")).toBe(0);
  });

  // @spec: prompts/BP-29-extras-selfhost-purge.md "Given a backup made before a purge When it is restored Then the purged people are removed again by the erasure log replay (F-S9-08, D623)."
  it("restoring a backup from before the purge replays the erasure log, so purged people do not come back", async () => {
    const db = track(await openMemoryDb());
    const ws = await wsOf(db);
    const gone = await seedPerson(db, { firstCollectedMs: T0 - 13 * MONTH });
    const kept = await seedPerson(db, { firstCollectedMs: T0 - DAY });
    const backup = await snapshot(db);
    await runRetentionPurge(db, { ws, nowMs: T0 });
    const entries = await readErasureLog(db, { ws });
    expect(entries).toHaveLength(1);
    const restored = track(await reopen(backup));
    expect(await count(restored, "select * from people where id = $1", [gone.personId])).toBe(1);
    await replayErasureLog(restored, { ws, entries });
    expect(await count(restored, "select * from people where id = $1", [gone.personId])).toBe(0);
    expect(await count(restored, "select * from people where id = $1", [kept.personId])).toBe(1);
  });
});
