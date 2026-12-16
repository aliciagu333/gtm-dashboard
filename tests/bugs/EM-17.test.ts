// EM-17 (home BP-12a): Gmail's project-wide daily quota (403 dailyLimitExceeded) pauses all
// sending for the workspace and records a health event; nothing retries into the wall.
import { describe, it, expect, afterEach } from "vitest";
import { gateWorld, type GateWorld } from "../support/gate";
import { sendStep } from "@/lib/send/dispatch";
import { canSend } from "@/lib/send/gate";

let w: GateWorld | null = null;
afterEach(async () => {
  await w?.rig.db.close();
  w = null;
});

describe("EM-17 project quota pauses sending", () => {
  it("a 403 dailyLimitExceeded sets a send pause and a health event, and the next item is held", async () => {
    w = await gateWorld({ people: [{ email: "dana@example.com" }, { email: "lee@example.com" }], steps: [{ channel: "email", dayOffset: 0, person: 0 }, { channel: "email", dayOffset: 0, person: 1 }] });
    w.rig.fake.failNext("messages.send", { status: 403, body: { error: { code: 403, message: "Daily Limit Exceeded", errors: [{ reason: "dailyLimitExceeded", domain: "usageLimits" }] } } });
    const r = await sendStep(w.rig.db, { stepId: w.o.steps[0].id }, w.deps());
    expect(r.result).not.toBe("sent");
    const ws = await w.rig.db.query<{ paused_at: unknown }>("select paused_at from workspaces where id = $1", [w.rig.ws]);
    expect(ws.rows[0].paused_at).not.toBeNull();
    const ev = await w.rig.db.query<{ n: number }>("select count(*)::int as n from health_events where action = 'pause'");
    expect(ev.rows[0].n).toBeGreaterThanOrEqual(1);
    const calls = w.rig.fake.callCount("messages.send");
    expect(await canSend(w.rig.db, { stepId: w.o.steps[1].id }, w.deps())).toMatchObject({ ok: false, check: "pauses" });
    await sendStep(w.rig.db, { stepId: w.o.steps[1].id }, w.deps());
    expect(w.rig.fake.callCount("messages.send")).toBe(calls);
  });
});
