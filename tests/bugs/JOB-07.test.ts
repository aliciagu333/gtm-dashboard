// JOB-07 (home BP-12a): a delayed run re-reads state at send time. An opt-out recorded after
// the step was approved and scheduled blocks it.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, type GateWorld } from "../support/gate";
import { createSuppressor } from "@/lib/suppression/suppress";
import { sendStep } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-07 stale payloads are re-read", () => {
  it("opt-out after scheduling: the delayed run is held at suppression and nothing is sent", async () => {
    w = await gateWorld();
    await w.rig.db.raw.query("update sequence_steps set status = 'scheduled' where id = $1", [w.o.steps[0].id]);
    await createSuppressor(w.rig.db).suppress(w.rig.ws, { email: w.o.people[0].email }, "reply_opt_out");
    w.rig.clock.now += 30 * 1000;
    const r = await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps({ nowMs: w.rig.clock.now }));
    expect(r.result).not.toBe("sent");
    expect(w.rig.fake.sendCount()).toBe(0);
  });
});
