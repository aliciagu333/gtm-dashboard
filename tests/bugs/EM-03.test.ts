// EM-03 (home BP-12a): Gmail's daily sending limit (429 with a retry time) pauses the mailbox
// until then; no further Gmail send calls are made, never a retry loop.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, getCount, TODAY, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";
import { canSend } from "@/lib/send/gate";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

const LIMIT_429 = {
  status: 429,
  body: { error: { code: 429, message: "User-rate limit exceeded.  Retry after 2026-12-07T19:00:00.000Z", errors: [{ reason: "rateLimitExceeded", message: "User-rate limit exceeded.  Retry after 2026-12-07T19:00:00.000Z" }] } },
};

describe("EM-03 the 429 limit is not retried in a loop", () => {
  it("after a 429 with a retry time, the mailbox waits until then and Gmail sees no more sends", async () => {
    w = await gateWorld({ people: [{ email: "dana@example.com" }, { email: "lee@example.com" }], steps: [{ channel: "email", dayOffset: 0, person: 0 }, { channel: "email", dayOffset: 0, person: 1 }] });
    w.rig.fake.failNext("messages.send", LIMIT_429);
    const first = await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    expect(first.result).not.toBe("sent");
    const calls = w.rig.fake.callCount("messages.send");
    for (let i = 0; i < 5; i++) await sendStep(w.rig.db, { stepId: w.o.steps[1].id }, w.deps());
    expect(w.rig.fake.callCount("messages.send")).toBe(calls);
    expect(await canSend(w.rig.db, { stepId: w.o.steps[1].id }, w.deps())).toMatchObject({ ok: false, check: "pauses" });
    // The slot the refused email held is given back: Gmail did not take it.
    expect(await getCount(w.rig, "mailbox", w.rig.mailboxId, TODAY)).toBe(0);
  });
});
