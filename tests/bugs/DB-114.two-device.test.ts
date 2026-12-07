// DB-114 (two-device): Two devices due to send the same step (the lock failed): the pre-send Sent search by Message-ID makes a duplicate impossible.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, FOUNDER, type MailRig } from "../support/mail";
import { queueSend, processSend, getSend, reconcileSends, reapStaleSending, RECONCILE_WINDOW_MS } from "../../src/lib/send/outbox";
import { startSendSession, type SendSession } from "../../src/lib/send/session";
import { runReplyCheck } from "../../src/lib/mail/reply-check";
import { getCaptureView } from "../../src/lib/mail/capture";
import { snapshot, reopen } from "../support/db";
import { GmailAdapter } from "../../src/lib/mail/gmail";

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

describe("DB-114 (sends) two devices, one email", () => {
  it("device B, restored from A's backup, finds A's message in Sent and does not send it again", async () => {
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const q = await queue(rig, "test:db114");
    const deviceB = await reopen(await snapshot(rig.db)); // B has the same queued row
    try {
      const sA = await session(rig, "laptop");
      expect((await processSend(rig.db, q.sendId, deps(rig, sA))).result).toBe("sent");
      // B's lock check was bypassed (stale lease taken): it still must not send twice.
      const gmailB = new GmailAdapter({ transport: rig.fake.transport(), getToken: () => rig!.token, nowMs: () => rig!.clock.now });
      const rigB: MailRig = { ...rig, db: deviceB, gmail: gmailB };
      const sB = await session(rigB, "phone");
      const out = await processSend(deviceB, q.sendId, deps(rigB, sB));
      expect(out.result).toBe("already_sent");
      expect(rig.fake.sendCount()).toBe(1);
      expect(rig.fake.sentWithMessageId(q.messageId)).toHaveLength(1);
    } finally {
      await deviceB.close();
    }
  });
});
