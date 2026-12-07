// DB-93: Google access revoked or expired (401 / invalid_grant): Gmail turns "needs sign-in", canSend reports the reason, no further attempts.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, FOUNDER, type MailRig } from "../support/mail";
import { queueSend, processSend, getSend, reconcileSends, reapStaleSending, RECONCILE_WINDOW_MS } from "../../src/lib/send/outbox";
import { startSendSession, type SendSession } from "../../src/lib/send/session";
import { runReplyCheck } from "../../src/lib/mail/reply-check";
import { getCaptureView } from "../../src/lib/mail/capture";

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

describe("DB-93 revoked access is never treated as healthy", () => {
  it("a 401 turns Gmail to needs sign-in, sends report the reason and no further attempts are made", async () => {
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const q = await queue(rig, "test:db93");
    rig.fake.revoke();
    rig.clock.now += MIN;
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const view = await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now });
    expect(view.state).toBe("bad");
    expect(view.reason).toBe("needs_sign_in");
    const calls = rig.fake.calls.length;
    for (let i = 0; i < 3; i++) {
      rig.clock.now += MIN;
      const out = await processSend(rig.db, q.sendId, deps(rig, s));
      expect(out.result).toBe("blocked");
      if (out.result === "blocked") expect(out.code).toBe("GMAIL_NEEDS_SIGN_IN");
      await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    }
    expect(rig.fake.calls.length).toBe(calls);
    expect((await getSend(rig.db, q.sendId)).status).toBe("queued");
  });
});
