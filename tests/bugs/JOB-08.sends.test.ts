// JOB-08 (sends): A sends row left in sending by a closed tab, crash or sleep becomes send_unknown on open, then reconciles by Sent search; never resent (D165).
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, FOUNDER, type MailRig } from "../support/mail";
import { queueSend, processSend, getSend, reconcileSends, reapStaleSending, RECONCILE_WINDOW_MS } from "../../src/lib/send/outbox";
import { startSendSession, type SendSession } from "../../src/lib/send/session";
import { runReplyCheck } from "../../src/lib/mail/reply-check";
import { getCaptureView } from "../../src/lib/mail/capture";
import { buildRawMessage } from "../../src/lib/mail/mime";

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

describe("JOB-08 (sends row) a send stuck in sending is reaped, never resent", () => {
  it("SENDING for 11 minutes becomes send_unknown; one from an earlier session too", async () => {
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const a = await queue(rig, "test:job08-a");
    const b = await queue(rig, "test:job08-b");
    const at = rig.clock.now;
    await rig.db.query("update sends set status = 'sending', attempted_at = to_timestamp($2::double precision / 1000), session_id = $3 where id = $1", [a.sendId, at, s.id]);
    await rig.db.query("update sends set status = 'sending', attempted_at = to_timestamp($2::double precision / 1000), session_id = 'earlier-session' where id = $1", [b.sendId, at]);
    // Same session, 1 minute later: only the earlier session's row is reaped.
    rig.clock.now += MIN;
    expect(await reapStaleSending(rig.db, { currentSessionId: s.id, nowMs: rig.clock.now })).toBe(1);
    expect((await getSend(rig.db, a.sendId)).status).toBe("sending");
    // 11 minutes in SENDING: reaped even in the same session.
    rig.clock.now += 10 * MIN;
    expect(await reapStaleSending(rig.db, { currentSessionId: s.id, nowMs: rig.clock.now })).toBe(1);
    expect((await getSend(rig.db, a.sendId)).status).toBe("send_unknown");
    rig.fake.putSent(buildRawMessage({ from: FOUNDER, to: TEST_RECIPIENT, subject: "Hello", text: "Hi Dana", messageId: a.messageId, gtmId: a.sendId, dateMs: rig.clock.now }));
    await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now });
    expect((await getSend(rig.db, a.sendId)).status).toBe("sent");
    expect(rig.fake.callCount("messages.send")).toBe(0);
  });
});
