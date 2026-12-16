// EM-18 (home BP-12a): our cap is enforced before Gmail, so Gmail's delayed quota never decides:
// with 31 queued and a cap of 30, the 31st is blocked by canSend before any Gmail call.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, setCount, setRamp, TODAY, type GateWorld } from "../support/gate";
import { canSend } from "@/lib/send/gate";
import { sendStep } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-18 the 31st is stopped by our gate, not by Gmail", () => {
  it("cap 30 reached: canSend blocks at cap and Gmail gets no send call", async () => {
    w = await gateWorld();
    await setRamp(w.rig, 12);
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 30);
    expect(await canSend(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ ok: false, check: "cap" });
    await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    expect(w.rig.fake.callCount("messages.send")).toBe(0);
  });
});
