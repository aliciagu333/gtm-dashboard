// UI-43 re-test for BP-12a (home BP-09): Undo really undoes. Undo before the first send: the
// gate refuses and no outbox row exists. After the first send, Undo is refused.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, type GateWorld } from "../support/gate";
import { ownerCtx, idem } from "../support/outreach";
import { undoApproval } from "../support/seams";
import { sendStep } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("UI-43 Undo and the gate agree", () => {
  it("approve then Undo before the first send: held at approval, 0 sends rows", async () => {
    w = await gateWorld();
    const ctx = await ownerCtx(w.rig.db);
    expect((await undoApproval(w.rig.db, ctx, { sequenceId: w.o.sequenceId, idempotencyId: idem("undo") })).ok).toBe(true);
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "held", check: "approval" });
    const n = await w.rig.db.query<{ n: number }>("select count(*)::int as n from sends");
    expect(n.rows[0].n).toBe(0);
  });

  it("after the first send, Undo is refused and the email stays sent", async () => {
    w = await gateWorld();
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "sent" });
    const ctx = await ownerCtx(w.rig.db);
    const r = await undoApproval(w.rig.db, ctx, { sequenceId: w.o.sequenceId, idempotencyId: idem("undo") });
    expect(r.ok).toBe(false);
    expect(w.rig.fake.sendCount()).toBe(1);
  });
});
