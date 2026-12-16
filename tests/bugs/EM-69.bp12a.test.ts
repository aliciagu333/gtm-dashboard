// EM-69 re-test for BP-12a (home BP-03e): through the gate, a reply that arrived 1 s before the
// send is found by the fresh check and the send does not happen.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-69 a reply right before the send stops it, through the gate", () => {
  it("reply 1 s before: not sent", async () => {
    w = await gateWorld();
    w.rig.clock.now += 20_000;
    w.rig.fake.deliver({ from: w.o.people[0].email, subject: "Re: Quick question", body: "Not now, thanks.", atMs: w.rig.clock.now - 1000 });
    const r = await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps({ nowMs: w.rig.clock.now }));
    expect(r.result).not.toBe("sent");
    expect(w.rig.fake.sendCount()).toBe(0);
  });
});
