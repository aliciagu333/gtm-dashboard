// EM-66 re-test for BP-12b (home BP-16): times the founder sees for a send are the recipient's,
// with a zone label: a London recipient and a Los Angeles founder.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, local, type GateWorld } from "../support/sched";
import { scheduleApproved } from "@/lib/schedule/scheduler";
import { sendConfirmation } from "@/lib/send/controls";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-66 recipient time, labelled", () => {
  it("the confirmation names London time for a London recipient", async () => {
    w = await zoneWorld("Europe/London");
    await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    const c = await sendConfirmation(w.rig.db, { sequenceId: w.o.sequenceId, nowMs: w.rig.clock.now });
    expect(c.text).toMatch(/London/);
    const l = local(c.firstSendAtMs, "Europe/London");
    expect(c.text).toContain(`${String(l.h).padStart(2, "0")}:${String(l.mi).padStart(2, "0")}`);
  });
});
