// EM-70: Sent search lag: the reconcile retries for up to 10 minutes and never auto-resends.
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

describe("EM-70 Message-ID search lag", () => {
  it("found on the third search: marked sent, no resend; never found: Owner decides, still no resend", async () => {
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const q = await queue(rig, "test:em70");
    rig.fake.failNext("messages.send", { kind: "accept_then_throw" });
    await processSend(rig.db, q.sendId, deps(rig, s));
    rig.fake.sentSearchLag = 2;
    for (let i = 0; i < 3; i++) {
      rig.clock.now += MIN;
      await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now });
    }
    expect((await getSend(rig.db, q.sendId)).status).toBe("sent");
    expect(rig.fake.sendCount()).toBe(1);

    const lost = await queue(rig, "test:em70-lost");
    rig.fake.failNext("messages.send", { status: 502 });
    await processSend(rig.db, lost.sendId, deps(rig, s));
    for (let t = 0; t <= RECONCILE_WINDOW_MS + MIN; t += 2 * MIN) {
      rig.clock.now += 2 * MIN;
      await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now });
    }
    const row = await getSend(rig.db, lost.sendId);
    expect(row.status).toBe("send_unknown");
    expect(row.needsOwner).toBe(true);
    expect(rig.fake.callCount("messages.send")).toBe(2);
  });
});
