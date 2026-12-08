// JOB-35 (home BP-12b): one clock. The tick, the gate and every stored time use the injected
// clock, so a second clock running 2 minutes ahead never changes what is due or what is stored.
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

describe("JOB-35 one clock", () => {
  it("a step due at T+2 min is not sent at T, and the sent time stored is the injected clock's", async () => {
    w = await zoneWorld("America/Los_Angeles");
    const t = w.rig.clock.now;
    await dueAt(w, w.o.steps[0].id, t + 2 * MIN);
    await runSchedulerTick(w.rig.db, w.deps({ nowMs: t }));
    expect(w.rig.fake.sendCount()).toBe(0);
    w.rig.clock.now = t + 2 * MIN;
    await runSchedulerTick(w.rig.db, w.deps());
    const r = await w.rig.db.query<{ a: string | Date }>("select attempted_at as a from sends where step_id = $1", [w.o.steps[0].id]);
    const v = r.rows[0].a;
    expect(typeof v === "string" ? Date.parse(v) : v.getTime()).toBe(t + 2 * MIN);
  });
});
