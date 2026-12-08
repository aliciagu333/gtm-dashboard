// EM-05 (home BP-12a): one mailbox sends one email at a time, so Gmail's per-user concurrency
// limit is never hit: 5 queued sends, at most 1 Gmail send in flight.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, ALLOWLIST, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";
import { GmailAdapter } from "@/lib/mail/gmail";
import type { FakeHttpRequest } from "@/fakes/gmail";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-05 one send in flight per mailbox", () => {
  it("5 sends started together: never more than 1 executing at Gmail", async () => {
    const emails = ["dana@example.com", "lee@example.com", "p2@example.com", "p3@example.com", "p4@example.com"];
    w = await gateWorld({ people: emails.map((email) => ({ email })), steps: emails.map((_, i) => ({ channel: "email" as const, dayOffset: 0, person: i })) });
    const rig = w.rig;
    const t = rig.fake.transport();
    let inFlight = 0;
    let peak = 0;
    const gmail = new GmailAdapter({
      transport: async (req: FakeHttpRequest) => {
        if (req.method !== "POST") return t(req);
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((r) => setTimeout(r, 20));
        try {
          return await t(req);
        } finally {
          inFlight--;
        }
      },
      getToken: () => rig.token,
      nowMs: () => rig.clock.now,
    });
    const deps = { ...w.deps({ gmail }), allowlist: [...ALLOWLIST, ...emails] };
    await Promise.all(w.o.steps.map((s) => sendStep(rig.db, { stepId: s.id }, deps)));
    expect(peak).toBe(1);
    expect(rig.fake.sendCount()).toBeGreaterThanOrEqual(1);
  });
});
