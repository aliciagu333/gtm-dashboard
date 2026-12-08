// UI-54 (home BP-12b): the paused state is never stale on another screen: a second reader sees
// the kill switch on its next read, and an approval while paused says sending is paused.
import { describe, it, expect, afterEach } from "vitest";
import { zoneWorld, type GateWorld } from "../support/sched";
import { statusStrip, sendConfirmation } from "@/lib/send/controls";
import { scheduleApproved } from "@/lib/schedule/scheduler";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("UI-54 no stale Sending", () => {
  it("kill on in one tab: the other tab's next strip read is stopped, and the confirmation says Sending paused", async () => {
    w = await zoneWorld("America/Los_Angeles");
    await scheduleApproved(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, seed: 1 });
    const op = w.deps().operator;
    expect((await statusStrip(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now, operator: op })).state).not.toBe("paused");
    await w.rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = 'kill'");
    const s = await statusStrip(w.rig.db, { ws: w.rig.ws, nowMs: w.rig.clock.now + 1000, operator: op });
    expect(["paused", "stopped"]).toContain(s.state);
    const c = await sendConfirmation(w.rig.db, { sequenceId: w.o.sequenceId, nowMs: w.rig.clock.now + 1000 });
    expect(c.text).toMatch(/sending paused/i);
  });
});
