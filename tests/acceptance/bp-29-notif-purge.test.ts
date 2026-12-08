// BP-29 acceptance: notification toggles on BP-23's notif_prefs value (F-S9-04, D621) and the
// 12-month retention purge (F-S9-08, GC-G4, D623) through BP-23's erase_person() and erasure_log.
// The main purge case (engaged people kept, steps cancelled) is in bp-29-purge-engaged.test.ts (D628).
//
// Seams (D624):
//   @/lib/notify/prefs     NOTIF_TYPES, SAFETY_TYPES, NOTIF_DEFAULTS; readPrefs(db, { ws });
//                          savePrefs(db, ctx, { types?, pauseRealtime?, nowMs }); routeFor(prefs, type, nowMs) -> "realtime" | "digest"
//   @/lib/retention/purge  runRetentionPurge(db, { ws, nowMs }) -> { order, removed, cancelled: { stepId, reason }[], batches };
//                          lastPurge(db, { ws }) -> { atMs, removed } | null
//   @/lib/privacy/erasure  readErasureLog(db, { ws }); replayErasureLog(db, { ws, entries }) (BP-23)
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, snapshot, reopen, type Db } from "../support/db";
import { T0, DAY, MONTH, count, ownerCtx, wsOf, seedPerson, seedManyPeople } from "../support/later";
import { NOTIF_TYPES, SAFETY_TYPES, NOTIF_DEFAULTS, readPrefs, savePrefs, routeFor } from "@/lib/notify/prefs";
import { runRetentionPurge } from "@/lib/retention/purge";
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

  // @spec: prompts/BP-29-extras-selfhost-purge.md "the pause moves only non-safety items to the digest and ends by itself"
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
  // @spec: prompts/BP-29-extras-selfhost-purge.md "200 per transaction, resumable, idempotent"
  it("450 due people go in 3 batches of at most 200; a laptop closed for a month just runs it at the next open", async () => {
    const db = track(await openMemoryDb());
    const ws = await wsOf(db);
    await seedManyPeople(db, 450, T0 - 14 * MONTH);
    const r = await runRetentionPurge(db, { ws, nowMs: T0 + MONTH });
    expect(r).toMatchObject({ removed: 450, batches: 3 });
    expect(await count(db, "select * from people")).toBe(0);
  });

  // @spec: prompts/BP-29-extras-selfhost-purge.md "Given a backup made before a purge When restored Then purged people are removed again by the erasure log replay (D623)."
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
