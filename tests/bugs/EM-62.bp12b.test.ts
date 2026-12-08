// EM-62 re-test for BP-12b (home BP-03e): every step gets its own Message-ID, fixed at creation,
// on the sender's domain; a follow-up never reuses step 1's.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, at, MIN, type GateWorld } from "../support/sched";
import { runSchedulerTick } from "@/lib/schedule/scheduler";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

async function dueAt(x: GateWorld, stepId: string, ms: number): Promise<void> {
  await x.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [stepId, ms]);
}

describe("EM-62 Message-IDs per step", () => {
  it("steps 1 and 2: two different ids, both <...@example.com>", async () => {
    w = await zoneWorld("America/Los_Angeles");
    await dueAt(w, w.o.steps[0].id, w.rig.clock.now);
    await runSchedulerTick(w.rig.db, w.deps());
    w.rig.clock.now += MIN;
    await dueAt(w, w.o.steps[1].id, w.rig.clock.now);
    await runSchedulerTick(w.rig.db, w.deps());
    const ids = (await w.rig.db.query<{ m: string }>("select message_id as m from sends order by created_at")).rows.map((r) => r.m);
    expect(ids.length).toBe(2);
    expect(ids[0]).not.toBe(ids[1]);
    for (const id of ids) expect(id).toMatch(/^<[^@<>]+@example\.com>$/);
  });
});
