// JOB-41 (home BP-12a): a manual email copied but never marked sent is not assumed sent: after
// 48 h it shows as a reminder, and nothing is ever sent for it automatically.
//   @/lib/manual/reminders  MANUAL_CONFIRM_AFTER_MS (48 h); unconfirmedManual(db, { ws, nowMs }) -> Array<{ stepId; copiedAtMs }>
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, getCount, TODAY, HOUR, MIN, type GateWorld } from "../support/gate";
import { ownerCtx, idem } from "../support/outreach";
import { chooseSendMode } from "@/lib/setup/inbox";
import { copyEmail } from "@/lib/manual/actions";
import { unconfirmedManual, MANUAL_CONFIRM_AFTER_MS } from "@/lib/manual/reminders";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-41 never marked sent is never auto-sent", () => {
  it("copied and unconfirmed for 48 h: one reminder, no send, no counter", async () => {
    w = await gateWorld();
    const ctx = await ownerCtx(w.rig.db);
    await chooseSendMode(w.rig.db, ctx, { mode: "manual", idempotencyId: idem("mode") });
    const at = w.rig.clock.now;
    expect((await copyEmail(w.rig.db, ctx, { stepId: w.o.steps[0].id, idempotencyId: idem("copy"), nowMs: at })).ok).toBe(true);
    expect(MANUAL_CONFIRM_AFTER_MS).toBe(48 * HOUR);
    expect(await unconfirmedManual(w.rig.db, { ws: w.rig.ws, nowMs: at + 47 * HOUR })).toEqual([]);
    const due = await unconfirmedManual(w.rig.db, { ws: w.rig.ws, nowMs: at + 48 * HOUR + MIN });
    expect(due.map((d) => d.stepId)).toEqual([w.o.steps[0].id]);
    expect(w.rig.fake.sendCount()).toBe(0);
    const n = await w.rig.db.query<{ n: number }>("select count(*)::int as n from sends where step_id = $1 and status = 'sent'", [w.o.steps[0].id]);
    expect(n.rows[0].n).toBe(0);
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(0);
  });
});
