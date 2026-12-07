// EM-72: Gmail quota hit by polling: a 429 backs off and health shows checking paused.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, FOUNDER, type MailRig } from "../support/mail";
import { queueSend, processSend, getSend, reconcileSends, reapStaleSending, RECONCILE_WINDOW_MS } from "../../src/lib/send/outbox";
import { startSendSession, type SendSession } from "../../src/lib/send/session";
import { runReplyCheck } from "../../src/lib/mail/reply-check";
import { getCaptureView } from "../../src/lib/mail/capture";
import { nextBackoffMs } from "../../src/lib/mail/reply-check";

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

describe("EM-72 polling backs off on 429", () => {
  it("back-off grows and is capped, the next tick makes no call, and health says checking paused", async () => {
    expect(nextBackoffMs(null)).toBe(MIN);
    expect(nextBackoffMs(MIN)).toBe(2 * MIN);
    expect(nextBackoffMs(8 * MIN)).toBe(15 * MIN);
    expect(nextBackoffMs(15 * MIN)).toBe(15 * MIN);
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    rig.fake.failNext("history.list", { status: 429 });
    rig.clock.now += MIN;
    expect((await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now })).code).toBe("rate_limited");
    const calls = rig.fake.calls.length;
    rig.clock.now += 30_000;
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(rig.fake.calls.length).toBe(calls);
    expect((await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now })).words.toLowerCase()).toContain("checking paused");
  });
});
