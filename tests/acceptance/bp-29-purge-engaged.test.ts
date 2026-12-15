// BP-29 acceptance, the main 12-month purge case (F-S9-08, GC-G4, D623). Split from
// bp-29-notif-purge.test.ts (D628) so the rest of that file runs on every PR: this case seeds
// sequences, meetings and deals, which arrive with BP-07, BP-16 and BP-17 (needsProvider).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, DAY, MONTH, count, wsOf, seedPerson, seedScheduledStep, seedHumanReply, seedMeeting, seedOpenDeal } from "../support/later";
import { runRetentionPurge, lastPurge } from "@/lib/retention/purge";

const dbs: Db[] = [];
const track = (d: Db) => (dbs.push(d), d);
afterEach(async () => {
  while (dbs.length) await dbs.pop()?.close();
});

describe("12-month retention purge (F-S9-08, GC-G4, D623)", () => {
  // @spec: prompts/BP-29-extras-selfhost-purge.md "Given unengaged people first collected over 12 months ago When the app opens Then the purge removes them while suppression and audit rows remain, a scheduled step for a purged person is cancelled with the reason shown, and a person with a reply, meeting or open deal in 12 months is kept without their clock reset (F-S9-08, GC-G4)."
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
    await db.query("insert into suppression_global (email_hash, domain_hash, reason, first_seen_at) values ('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', 'unsubscribe_link', to_timestamp($1 / 1000.0))", [old]);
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

});
