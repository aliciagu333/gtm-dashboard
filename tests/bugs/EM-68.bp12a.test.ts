// EM-68 re-test for BP-12a (home BP-03e): with Gmail reply checks failing for 20 minutes, a due
// step waits at the gate and nothing is sent.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, MIN, type GateWorld } from "../support/gate";
import { runReplyCheck } from "@/lib/mail/reply-check";
import { sendStep } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-68 failing reply checks hold sends", () => {
  it("20 minutes of failed checks: held at reply_capture, 0 emails", async () => {
    w = await gateWorld();
    w.rig.fake.failNext("history.list", { status: 503 }, 100);
    w.rig.fake.failNext("messages.list", { status: 503 }, 100);
    for (let m = 1; m <= 20; m++) {
      w.rig.clock.now += MIN;
      await runReplyCheck(w.rig.db, w.rig.mailboxId, { gmail: w.rig.gmail, nowMs: w.rig.clock.now });
    }
    const r = await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps({ nowMs: w.rig.clock.now }));
    expect(r).toMatchObject({ result: "held", check: "reply_capture" });
    expect(w.rig.fake.sendCount()).toBe(0);
  });
});
