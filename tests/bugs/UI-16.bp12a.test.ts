// UI-16 re-test for BP-12a (home BP-09): no optimistic "sending". With the kill switch on the
// gate answers with the plain "Sending paused" reason and nothing is sent.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";
import { GATE_REASONS } from "@/lib/send/gate";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("UI-16 kill switch on: the answer says so", () => {
  it("held at kill_switch with \"Sending paused\" in its words", async () => {
    w = await gateWorld();
    await w.rig.db.raw.query("update workspaces set paused_at = now(), paused_reason = 'kill'");
    const r = await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    expect(r).toEqual({ result: "held", check: "kill_switch", reason: GATE_REASONS.kill_switch });
    expect(GATE_REASONS.kill_switch).toMatch(/sending paused/i);
    expect(w.rig.fake.sendCount()).toBe(0);
  });
});
