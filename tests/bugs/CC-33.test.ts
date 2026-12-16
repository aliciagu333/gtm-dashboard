// CC-33 (home BP-12a): a retry after Gmail accepted never sends twice. The outbox row (unique
// send_key) exists before the Gmail call, and the Sent folder is searched before any retry.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, getCount, TODAY, MIN, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("CC-33 retries never send twice", () => {
  it("Gmail times out after accepting; the job retries 3 times; exactly 1 message at the fake", async () => {
    w = await gateWorld();
    w.rig.fake.failNext("messages.send", { kind: "accept_then_throw" });
    for (let i = 0; i < 4; i++) {
      w.rig.clock.now += MIN;
      await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps({ nowMs: w.rig.clock.now }));
    }
    expect(w.rig.fake.sendCount()).toBe(1);
    const rows = await w.rig.db.query<{ n: number }>("select count(*)::int as n from sends where step_id = $1", [w.o.steps[0].id]);
    expect(rows.rows[0].n).toBe(1);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(1);
  });
});
