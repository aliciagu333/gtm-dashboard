// JOB-02 (home BP-12a, also BP-03a): replaying a run for a step that is already sent, or whose
// send is unknown, makes 0 Gmail send calls.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});
const two = { people: [{ email: "dana@example.com" }, { email: "lee@example.com" }], steps: [{ channel: "email" as const, dayOffset: 0, person: 0 }, { channel: "email" as const, dayOffset: 0, person: 1 }] };

describe("JOB-02 replays make no Gmail send calls", () => {
  it("a sent step replayed 3 times: still one send call", async () => {
    w = await gateWorld();
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "sent" });
    for (let i = 0; i < 3; i++) await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    expect(w.rig.fake.callCount("messages.send")).toBe(1);
  });

  it("a send_unknown step replayed: no new send call", async () => {
    w = await gateWorld(two);
    w.rig.fake.failNext("messages.send", { kind: "throw" });
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "send_unknown" });
    const calls = w.rig.fake.callCount("messages.send");
    await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    expect(w.rig.fake.callCount("messages.send")).toBe(calls);
  });
});
