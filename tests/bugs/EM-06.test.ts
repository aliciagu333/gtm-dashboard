// EM-06: 403 domainPolicy is permanent: MAILBOX_BLOCKED_BY_ADMIN, no retry, the health line shows the admin step.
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

describe("EM-06 a domain policy block is permanent", () => {
  it("a 403 domainPolicy blocks the mailbox, is not retried and tells the founder to ask their admin", async () => {
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const a = await queue(rig, "test:em06-a");
    const b = await queue(rig, "test:em06-b");
    rig.fake.failNext("messages.send", { status: 403, body: { error: { code: 403, message: "Mail service not enabled", errors: [{ reason: "domainPolicy" }] } } });
    const out = await processSend(rig.db, a.sendId, deps(rig, s));
    expect(out.result).toBe("failed_not_sent");
    expect((await getSend(rig.db, a.sendId)).failureReason).toBe("MAILBOX_BLOCKED_BY_ADMIN");
    const view = await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now });
    expect(view.state).toBe("bad");
    expect(view.reason).toBe("admin_blocked");
    expect(view.fix).toMatch(/admin/i);
    const next = await processSend(rig.db, b.sendId, deps(rig, s));
    expect(next.result).toBe("blocked");
    if (next.result === "blocked") expect(next.code).toBe("MAILBOX_BLOCKED_BY_ADMIN");
    expect(rig.fake.callCount("messages.send")).toBe(1);
  });
});
