// CC-19 re-test for BP-12a (home BP-03a): a Gmail 500 is not swallowed. The send shows as
// unknown (never "sent", never silently retried), it is logged, and retries take no extra slot.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, getCount, TODAY, type GateWorld } from "../support/gate";
import { auditCount } from "../support/outreach";
import { sendStep } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("CC-19 BP-12a errors are not swallowed", () => {
  it("Gmail 500: the outcome is send_unknown, an audit row exists, and the counter moves once", async () => {
    w = await gateWorld();
    w.rig.fake.failNext("messages.send", { status: 500, body: { error: { code: 500, message: "Backend Error" } } });
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "send_unknown" });
    expect(await auditCount(w.rig.db, "send.unknown")).toBe(1);
    await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(1);
    expect(w.rig.fake.callCount("messages.send")).toBe(1);
  });
});
