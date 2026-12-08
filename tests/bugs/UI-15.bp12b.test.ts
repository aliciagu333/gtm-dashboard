// UI-15 re-test for BP-12b (home BP-09): replays and double presses make one send job per step:
// five schedulers and five ticks racing still give one sends row per step.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, at, type GateWorld } from "../support/sched";
import { scheduleApproved, runSchedulerTick } from "@/lib/schedule/scheduler";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("UI-15 one send job per step", () => {
  it("5 schedulers and 5 ticks at once: 1 sends row for the due step", async () => {
    w = await zoneWorld("America/Los_Angeles");
    await Promise.all(Array.from({ length: 5 }, () => scheduleApproved(w!.rig.db, { ws: w!.rig.ws, nowMs: w!.rig.clock.now, seed: 1 })));
    await w.rig.db.raw.query("update sequence_steps set scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [w.o.steps[0].id, w.rig.clock.now]);
    await Promise.all(Array.from({ length: 5 }, () => runSchedulerTick(w!.rig.db, w!.deps())));
    const n = await w.rig.db.query<{ n: number }>("select count(*)::int as n from sends where step_id = $1", [w.o.steps[0].id]);
    expect(n.rows[0].n).toBe(1);
    expect(w.rig.fake.sendCount()).toBe(1);
  });
});
