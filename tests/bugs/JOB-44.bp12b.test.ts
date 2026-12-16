// JOB-44 re-test for BP-12b (home BP-03a): reopening after sleep re-checks an overdue step
// before rescheduling it: a region that became unknown while asleep holds it with a reason.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, DAY, type GateWorld } from "../support/sched";
import { stepStatus } from "../support/outreach";
import { reopenCatchUp } from "@/lib/schedule/scheduler";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

async function dueAt(x: GateWorld, stepId: string, ms: number): Promise<void> {
  await x.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [stepId, ms]);
}

describe("JOB-44 overdue steps are re-checked on open", () => {
  it("3 days overdue with the region now unknown: not rescheduled, held with a reason; no email", async () => {
    w = await zoneWorld("America/Los_Angeles");
    await dueAt(w, w.o.steps[0].id, w.rig.clock.now);
    await w.rig.db.raw.query("update people set region = 'unknown' where id = $1", [w.o.people[0].id]);
    const r = await reopenCatchUp(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now + 3 * DAY });
    expect(r.rescheduled).not.toContain(w.o.steps[0].id);
    expect(await stepStatus(w.rig.db, w.o.steps[0].id)).toBe("blocked");
    const reason = await w.rig.db.query<{ r: string | null }>("select blocked_reason as r from sequence_steps where id = $1", [w.o.steps[0].id]);
    expect(reason.rows[0].r ?? "").not.toBe("");
    expect(w.rig.fake.sendCount()).toBe(0);
  });
});
