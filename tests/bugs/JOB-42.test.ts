// JOB-42 (home BP-12a): manual sends do not bypass the rules. A suppressed address cannot be
// copied (the reason is shown), and Mark sent is refused at the cap like any email.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, setCount, TODAY, type GateWorld } from "../support/gate";
import { ownerCtx, idem } from "../support/outreach";
import { chooseSendMode } from "@/lib/setup/inbox";
import { copyEmail, markSent } from "@/lib/manual/actions";
import { createSuppressor } from "@/lib/suppression/suppress";
import { GATE_REASONS } from "@/lib/send/gate";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-42 manual sends pass the same caps and suppression", () => {
  it("a suppressed address: Copy is refused with the suppression reason", async () => {
    w = await gateWorld();
    const ctx = await ownerCtx(w.rig.db);
    await chooseSendMode(w.rig.db, ctx, { mode: "manual", idempotencyId: idem("mode") });
    await createSuppressor(w.rig.db).suppress(w.rig.ws, { email: w.o.people[0].email }, "reply_opt_out");
    const r = await copyEmail(w.rig.db, ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("copy"), nowMs: w.rig.clock.now });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toBe(GATE_REASONS.suppression);
  });

  it("at the cap: Mark sent is refused and logs nothing as sent", async () => {
    w = await gateWorld();
    const ctx = await ownerCtx(w.rig.db);
    await chooseSendMode(w.rig.db, ctx, { mode: "manual", idempotencyId: idem("mode") });
    await copyEmail(w.rig.db, ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("copy"), nowMs: w.rig.clock.now });
    await setCount(w.rig, "mailbox", w.rig.mailboxId, TODAY, 10);
    const r = await markSent(w.rig.db, ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("sent"), nowMs: w.rig.clock.now });
    expect(r.ok).toBe(false);
    const n = await w.rig.db.query<{ n: number }>("select count(*)::int as n from sends where step_id = $1", [w.o.steps[0].id]);
    expect(n.rows[0].n).toBe(0);
  });
});
