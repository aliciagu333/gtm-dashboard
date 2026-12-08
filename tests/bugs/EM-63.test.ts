// EM-63 (home BP-12b): a threadId belongs to one mailbox. If the sequence moves to another
// mailbox, the next step carries no threadId from the old one.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, type GateWorld } from "../support/sched";
import { addMailbox } from "../support/gate";
import { runSchedulerTick } from "@/lib/schedule/scheduler";
import { buildStepMessage } from "@/lib/send/message";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

async function dueAt(x: GateWorld, stepId: string, ms: number): Promise<void> {
  await x.rig.db.raw.query("update sequence_steps set status = 'scheduled', scheduled_for = to_timestamp($2::double precision / 1000) where id = $1", [stepId, ms]);
}

describe("EM-63 no threadId across mailboxes", () => {
  it("step 1 from mailbox A, sequence moved to B: step 2 has no threadId from A", async () => {
    w = await zoneWorld("America/Los_Angeles");
    await dueAt(w, w.o.steps[0].id, w.rig.clock.now);
    await runSchedulerTick(w.rig.db, w.deps());
    const b = await addMailbox(w.rig, "sam@example.com");
    await w.rig.db.raw.query("update sequences set mailbox_id = $2 where id = $1", [w.o.sequenceId, b]);
    const m = await buildStepMessage(w.rig.db, { stepId: w.o.steps[1].id, nowMs: w.rig.clock.now });
    expect(m.ok).toBe(true);
    if (m.ok) expect(m.threadId).toBeNull();
  });
});
