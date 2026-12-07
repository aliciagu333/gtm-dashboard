// DB-114 re-test for BP-12a (home BP-01b): two simulated devices due to send the same step:
// exactly one email exists. A stale lock held by the other device is still not this device's.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, MIN, lease, OTHER_DEVICE, DEVICE, type GateWorld } from "../support/gate";
import { snapshot, reopen, type Db } from "../support/db";
import { session } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";

let other: Db | null = null;
afterEach(async () => {
  await other?.close();
  other = null;
});

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("DB-114 one sending device", () => {
  it("device B (a restored copy) and device A race: one email", async () => {
    w = await gateWorld();
    other = await reopen(await snapshot(w.rig.db));
    const b = w.deps({ deviceId: OTHER_DEVICE, lease: lease(DEVICE, w.rig.clock.now), session: session(w.rig.clock.now, OTHER_DEVICE) });
    await Promise.all([sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps()), sendStep(other, { stepId: w.o.steps[0].id }, b)]);
    expect(w.rig.fake.sendCount()).toBe(1);
  });

  it("the lock is stale (holder silent 10 minutes) but not taken over: device B still does not send", async () => {
    w = await gateWorld();
    other = await reopen(await snapshot(w.rig.db));
    const b = w.deps({ deviceId: OTHER_DEVICE, lease: lease(DEVICE, w.rig.clock.now - 10 * MIN), session: session(w.rig.clock.now, OTHER_DEVICE) });
    expect(await sendStep(other, { stepId: w.o.steps[0].id }, b)).toMatchObject({ result: "held", check: "sending_device" });
    expect(w.rig.fake.sendCount()).toBe(0);
  });
});
