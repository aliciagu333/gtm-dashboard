// EM-22: A password change revokes the Gmail grant: every new token is probed at once, so "Start sending" shows Reconnect and nothing sends.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, FOUNDER, type MailRig } from "../support/mail";
import { queueSend, processSend, getSend, reconcileSends, reapStaleSending, RECONCILE_WINDOW_MS } from "../../src/lib/send/outbox";
import { startSendSession, type SendSession } from "../../src/lib/send/session";
import { runReplyCheck } from "../../src/lib/mail/reply-check";
import { getCaptureView } from "../../src/lib/mail/capture";
import { getMailbox } from "../../src/lib/mail/mailbox";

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

describe("EM-22 a revoked token is caught when Start sending is pressed", () => {
  it("the Gmail probe fails with 401: Reconnect, no send attempted, capture BAD", async () => {
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    await queue(rig, "test:em22");
    rig.fake.revoke(); // the founder changed their Google password
    const probes = rig.fake.callCount("getProfile");
    const r = await startSendSession(rig.db, rig.ctx, { clicked: true, token: rig.token, lease: lease("laptop", rig.clock.now), deviceId: "laptop", nowMs: rig.clock.now, zone: ZONE, gmail: rig.gmail, mailboxId: rig.mailboxId });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("needs_sign_in");
      expect(r.message).toMatch(/reconnect/i);
    }
    expect(rig.fake.callCount("getProfile")).toBe(probes + 1); // the new token was probed at once
    expect(rig.fake.callCount("messages.send")).toBe(0);
    expect((await getMailbox(rig.db, rig.mailboxId))?.pausedReason).toBe("needs_sign_in");
    expect((await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now })).state).toBe("bad");
  });
});
