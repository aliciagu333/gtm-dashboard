// AI-45 (home BP-12b, also BP-11): no guessed region or zone. A person with no location
// evidence keeps region unknown (the gate applies the strict rules) and gets no guessed zone.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, at, type GateWorld } from "../support/sched";
import { canSend } from "@/lib/send/gate";
import { scheduleApproved } from "@/lib/schedule/scheduler";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("AI-45 no evidence, no guess", () => {
  it("region unknown blocks at the region check, and no zone means wait and ask", async () => {
    w = await zoneWorld(null, null);
    await w.rig.db.raw.query("update people set region = 'unknown' where id = $1", [w.o.people[0].id]);
    expect(await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ ok: false, check: "region" });
    const r = await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    expect(r.scheduled).toEqual([]);
    const tz = await w.rig.db.query<{ z: string | null }>("select time_zone as z from people where id = $1", [w.o.people[0].id]);
    expect(tz.rows[0].z).toBeNull();
  });
});
