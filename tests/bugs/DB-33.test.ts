// DB-33: Double send after Gmail OK and a lost commit: the Gmail call runs once; reconcile by Message-ID in Sent.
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

describe("DB-33 Gmail has no idempotency key, so the outbox is the key", () => {
  it("a fault after Gmail 200 and before the commit: retries never send a second time", async () => {
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const q = await queue(rig, "test:db33");
    rig.fake.failNext("messages.send", { kind: "accept_then_throw" });
    for (let i = 0; i < 5; i++) {
      await processSend(rig.db, q.sendId, deps(rig, s));
      rig.clock.now += MIN;
      await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now });
    }
    expect(rig.fake.callCount("messages.send")).toBe(1);
    expect(rig.fake.sendCount()).toBe(1);
    expect((await getSend(rig.db, q.sendId)).status).toBe("sent");
    // The same send_key cannot create a second row.
    const again = await queue(rig, "test:db33");
    expect(again.sendId).toBe(q.sendId);
    expect(again.created).toBe(false);
  });
});
