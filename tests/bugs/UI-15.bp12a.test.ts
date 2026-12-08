// UI-15 re-test for BP-12a (home BP-09): a double press or replay cannot double-send. Five
// passes for one step at once: one outbox row, one email.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, getCount, TODAY, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("UI-15 five at once, one send", () => {
  it("5 sendStep calls for one step in the same tick: 1 sends row, 1 email, 1 slot", async () => {
    w = await gateWorld();
    await Promise.all(Array.from({ length: 5 }, () => sendStep(w!.rig.db, { stepId: w!.o.steps[0].id }, w!.deps())));
    const n = await w.rig.db.query<{ n: number }>("select count(*)::int as n from sends where step_id = $1", [w.o.steps[0].id]);
    expect(n.rows[0].n).toBe(1);
    expect(w.rig.fake.sendCount()).toBe(1);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(1);
  });
});
