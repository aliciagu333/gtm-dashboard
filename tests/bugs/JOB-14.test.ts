// JOB-14 (home BP-12b): a scheduled time already in the past is never "sent now" at night; it
// moves to the recipient's next valid window.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, at, local, inDefaultWindow, HOUR, type GateWorld } from "../support/sched";
import { runSchedulerTick, reopenCatchUp } from "@/lib/schedule/scheduler";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

async function dueAt(x: GateWorld, stepId: string, ms: number): Promise<void> {
  await x.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [stepId, ms]);
}

const LA = "America/Los_Angeles";

describe("JOB-14 a past wait is rescheduled", () => {
  it("due at 02:00, seen at 03:00: not sent, moved to 08:00 or later the same morning", async () => {
    w = await zoneWorld(LA);
    const two = at(LA, 2026, 12, 8, 2);
    await dueAt(w, w.o.steps[0].id, two);
    w.rig.clock.now = two + HOUR;
    await reopenCatchUp(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now });
    await runSchedulerTick(w.rig.db, w.deps());
    expect(w.rig.fake.sendCount()).toBe(0);
    const s = await w.rig.db.query<{ s: string | Date }>("select scheduled_for as s from sequence_steps where id = $1", [w.o.steps[0].id]);
    const v = s.rows[0].s;
    const ms = typeof v === "string" ? Date.parse(v) : v.getTime();
    expect(inDefaultWindow(ms, LA)).toBe(true);
    expect(local(ms, LA)).toMatchObject({ d: 8 });
  });
});
