// EM-31: Reply capture silently stopping: no successful Inbox + Spam check for 5 minutes while sending turns capture BAD and blocks the step (REPLY_CAPTURE_UNHEALTHY).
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

describe("EM-31 capture that stops checking is BAD", () => {
  it("no successful check for 5 minutes while sending blocks the step with Replies not checked", async () => {
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const q = await queue(rig, "test:em31");
    // The tab was throttled: no check ran for 5 minutes. The pre-send check then fails too.
    rig.clock.now += 5 * MIN;
    expect((await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now })).state).toBe("bad");
    rig.fake.failNext("history.list", { status: 500 });
    const out = await processSend(rig.db, q.sendId, deps(rig, s));
    expect(out.result).toBe("blocked");
    if (out.result === "blocked") {
      expect(out.code).toBe("REPLY_CAPTURE_UNHEALTHY");
      expect(out.message).toBe("Replies not checked");
    }
    expect(rig.fake.callCount("messages.send")).toBe(0);
  });
});
