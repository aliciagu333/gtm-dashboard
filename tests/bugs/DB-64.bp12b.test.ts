// DB-64 re-test for BP-12b (home BP-01a): due-ness is decided by the frozen injected time:
// one second before scheduled_for nothing sends, at scheduled_for it does.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, at, type GateWorld } from "../support/sched";
import { runSchedulerTick } from "@/lib/schedule/scheduler";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

async function dueAt(x: GateWorld, stepId: string, ms: number): Promise<void> {
  await x.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [stepId, ms]);
}

describe("DB-64 frozen time decides due", () => {
  it("T-1 s: not sent; T: sent", async () => {
    w = await zoneWorld("America/Los_Angeles");
    const t = w.rig.clock.now + 30_000;
    await dueAt(w, w.o.steps[0].id, t);
    w.rig.clock.now = t - 1000;
    await runSchedulerTick(w.rig.db, w.deps());
    expect(w.rig.fake.sendCount()).toBe(0);
    w.rig.clock.now = t;
    await runSchedulerTick(w.rig.db, w.deps());
    expect(w.rig.fake.sendCount()).toBe(1);
  });
});
