// CC-31 re-test for BP-12b (home BP-09): Undo before the first send really stops it: the steps are
// ready, the account awaiting_owner, and no Gmail call ever happens for them.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, MIN, type GateWorld } from "../support/sched";
import { ownerCtx, idem, stepStatus, accountStatus } from "../support/outreach";
import { runSchedulerTick } from "@/lib/schedule/scheduler";
import { undoSend } from "@/lib/send/controls";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

async function dueAt(x: GateWorld, stepId: string, ms: number): Promise<void> {
  await x.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [stepId, ms]);
}

describe("CC-31 Undo is real", () => {
  it("scheduled, Undo, then the due time passes: no Gmail call", async () => {
    w = await zoneWorld("America/Los_Angeles");
    await dueAt(w, w.o.steps[0].id, w.rig.clock.now + MIN);
    expect((await undoSend(w.rig.db, await ownerCtx(w.rig.db), { sequenceId: w.o.sequenceId, idempotencyId: idem("u") })).ok).toBe(true);
    w.rig.clock.now += 2 * MIN;
    await runSchedulerTick(w.rig.db, w.deps());
    expect(w.rig.fake.callCount("messages.send")).toBe(0);
    expect(await stepStatus(w.rig.db, w.o.steps[0].id)).toBe("ready");
    expect(await accountStatus(w.rig.db, w.o.accountId)).toBe("awaiting_owner");
  });
});
