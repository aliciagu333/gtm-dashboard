// EM-73: Expired history checkpoint (404): a full Inbox + Spam search since the last successful check; healthy only after it completes.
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

describe("EM-73 an expired history checkpoint never means no new mail", () => {
  it("404 on history.list runs the full search, finds the reply and stops the account", async () => {
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const first = await queue(rig, "test:em73-1");
    await processSend(rig.db, first.sendId, deps(rig, s));
    const follow = await queue(rig, "test:em73-2");
    rig.clock.now += 7 * 24 * 60 * MIN;
    rig.token = { ...rig.token, expiresAtMs: rig.clock.now + 60 * MIN }; // a week later the founder has a fresh sign-in (D330)
    rig.fake.deliver({ from: TEST_RECIPIENT, inReplyTo: first.messageId, atMs: rig.clock.now - 60 * MIN });
    rig.fake.expireHistory();
    const r = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r.fullSearch).toBe(true);
    expect(r.replies).toHaveLength(1);
    expect((await getSend(rig.db, follow.sendId)).status).toBe("cancelled");
    const lists = rig.fake.calls.filter((c) => c.op === "messages.list").map((c) => c.query.q ?? "");
    expect(lists.some((q) => q.includes("in:inbox") && q.includes("in:spam") && q.includes("after:"))).toBe(true);
    expect((await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now })).state).toBe("healthy");
  });
});
