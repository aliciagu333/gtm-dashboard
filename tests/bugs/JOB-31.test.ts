// JOB-31 (home BP-12b): an unknown time zone is never guessed. The register's proof computes the
// window in the Owner's zone and shows the assumption; the BP-12b prompt is stricter ("HQ zone if
// the person's is unknown, otherwise wait and ask") and wins (D461): no zone, no send, a question.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, type GateWorld } from "../support/sched";
import { scheduleApproved } from "@/lib/schedule/scheduler";
import { whatSendsNext } from "@/lib/send/controls";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-31 unknown zone: wait and ask", () => {
  it("no person or HQ zone: not scheduled, and What sends next shows the question", async () => {
    w = await zoneWorld(null, null);
    const r = await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    expect(r.scheduled).toEqual([]);
    const n = await whatSendsNext(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now });
    expect(n.blocked.find((b) => b.stepId === w!.o.steps[0].id)?.reason).toMatch(/time zone/i);
  });
});
