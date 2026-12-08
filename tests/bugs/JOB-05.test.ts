// JOB-05 (home BP-12a): an idempotency memory that expires cannot cause a second email: the
// outbox's unique send_key blocks a re-run days later.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, HOUR, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("JOB-05 the outbox constraint outlives any key TTL", () => {
  it("the same step re-triggered 3 days later: one sends row, one email", async () => {
    w = await gateWorld();
    expect(await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps())).toMatchObject({ result: "sent" });
    const key = (await w.rig.db.query<{ k: string }>("select send_key as k from sends where step_id = $1", [w.o.steps[0].id])).rows[0].k;
    w.rig.clock.now += 72 * HOUR;
    await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps({ nowMs: w.rig.clock.now }));
    expect(w.rig.fake.sendCount()).toBe(1);
    let refused = false;
    try {
      await w.rig.db.raw.query(
        "insert into sends (workspace_id, mailbox_id, kind, status, send_key, message_id, recipient) values ($1, $2, 'first_touch', 'queued', $3, '<dup@example.com>', 'dana@example.com')",
        [w.rig.ws, w.rig.mailboxId, key],
      );
    } catch {
      refused = true;
    }
    expect(refused).toBe(true);
  });
});
