// UI-97 (send-session): A token expiring during a send session: pending sends wait with "Click Keep sending" and nothing fails silently.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, FOUNDER, type MailRig } from "../support/mail";
import { queueSend, processSend, getSend, reconcileSends, reapStaleSending, RECONCILE_WINDOW_MS } from "../../src/lib/send/outbox";
import { startSendSession, type SendSession } from "../../src/lib/send/session";
import { runReplyCheck } from "../../src/lib/mail/reply-check";
import { getCaptureView } from "../../src/lib/mail/capture";
import { sessionAllows } from "../../src/lib/send/session";
import { RENEW_BEFORE_MS } from "../../src/lib/auth/token";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});
const lease = (deviceId: string, at: number) => ({ deviceId, deviceName: deviceId, heartbeatAtMs: at });
async function session(r: MailRig, deviceId = "laptop") {
  const s = await startSendSession(r.db, r.ctx, { clicked: true, token: r.token, lease: lease(deviceId, r.clock.now), deviceId, nowMs: r.clock.now, zone: ZONE, gmail: r.gmail, mailboxId: r.mailboxId });
  if (!s.ok) throw new Error(s.message);
  return s.session;
}
const deps = (r: MailRig, s: SendSession | null) => ({ gmail: r.gmail, session: s, token: r.token, appEnv: "development" as const, allowlist: ALLOWLIST, nowMs: r.clock.now, zone: ZONE });
const queue = (r: MailRig, key: string, extra: Record<string, unknown> = {}) =>
  queueSend(r.db, { ws: r.ws, mailboxId: r.mailboxId, to: TEST_RECIPIENT, subject: "Hello", text: "Hi Dana", sendKey: key, ...extra }, { nowMs: r.clock.now });

describe("UI-97 (send session) token expiry pauses sends with one click to continue", () => {
  it("within 5 minutes of expiry the pending send waits for Keep sending; no Gmail call, row stays queued", async () => {
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const q = await queue(rig, "test:ui97");
    rig.clock.now = rig.token.expiresAtMs - RENEW_BEFORE_MS + 1000;
    const gate = sessionAllows(s, rig.token, { nowMs: rig.clock.now, zone: ZONE });
    expect(gate.ok).toBe(false);
    if (!gate.ok) {
      expect(gate.code).toBe("KEEP_SENDING");
      expect(gate.message).toBe("Click Keep sending");
    }
    const calls = rig.fake.calls.length;
    const out = await processSend(rig.db, q.sendId, deps(rig, s));
    expect(out.result).toBe("waiting");
    if (out.result === "waiting") expect(out.message).toBe("Click Keep sending");
    expect(rig.fake.calls.length).toBe(calls);
    expect((await getSend(rig.db, q.sendId)).status).toBe("queued");
  });
});
