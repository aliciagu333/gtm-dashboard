// EM-31 re-test for BP-12a (home BP-03e): no successful reply check for 5 minutes blocks the
// step inside canSend with "Replies not checked".
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, MIN, type GateWorld } from "../support/gate";
import { canSend, GATE_REASONS } from "@/lib/send/gate";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-31 stale reply capture blocks inside the gate", () => {
  it("4 minutes since the last check passes; 5 minutes and 1 second is held at reply_capture", async () => {
    w = await gateWorld();
    const at = w.rig.clock.now;
    expect(await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps({ nowMs: at + 4 * MIN }))).toEqual({ ok: true });
    const r = await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps({ nowMs: at + 5 * MIN + 1000 }));
    expect(r).toMatchObject({ ok: false, check: "reply_capture" });
    expect(GATE_REASONS.reply_capture).toBe("Replies not checked");
  });
});
