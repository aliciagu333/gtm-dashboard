// EM-62: Proof of send: our own Message-ID on each email, found in Sent through the adapter after sending (proof_source sent_folder).
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, FOUNDER, type MailRig } from "../support/mail";
import { queueSend, processSend, getSend, reconcileSends, reapStaleSending, RECONCILE_WINDOW_MS } from "../../src/lib/send/outbox";
import { startSendSession, type SendSession } from "../../src/lib/send/session";
import { runReplyCheck } from "../../src/lib/mail/reply-check";
import { getCaptureView } from "../../src/lib/mail/capture";
import { newMessageId } from "../../src/lib/mail/mime";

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

describe("EM-62 our Message-ID proves the send", () => {
  it("each send gets a unique Message-ID fixed at creation and is confirmed in Sent", async () => {
    const ids = new Set(Array.from({ length: 50 }, (_, i) => newMessageId(FOUNDER, `id-${i}`)));
    expect(ids.size).toBe(50);
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const q = await queue(rig, "test:em62");
    expect((await getSend(rig.db, q.sendId)).messageId).toBe(q.messageId);
    await expect(rig.db.query("update sends set message_id = '<other@example.com>' where id = $1", [q.sendId])).rejects.toThrow();
    expect((await processSend(rig.db, q.sendId, deps(rig, s))).result).toBe("sent");
    await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now });
    const row = await getSend(rig.db, q.sendId);
    expect(row.proofSource).toBe("sent_folder");
    expect(rig.fake.sentWithMessageId(q.messageId)).toHaveLength(1);
  });
});
