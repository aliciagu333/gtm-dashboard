// SEC-48: Google disables the shared sign-in client: every Gmail call says grant revoked; all sends pause with a named reason and no data is lost.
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

describe("SEC-48 a disabled sign-in client pauses everything safely", () => {
  it("grant revoked on every call pauses all sends with a named reason and keeps every row", async () => {
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await session(rig);
    const ids = [];
    for (let i = 0; i < 3; i++) ids.push((await queue(rig, `test:sec48-${i}`)).sendId);
    rig.fake.revoke();
    for (const id of ids) {
      const out = await processSend(rig.db, id, deps(rig, s));
      expect(out.result).toBe("blocked");
      if (out.result === "blocked") {
        expect(out.code).toBe("GMAIL_NEEDS_SIGN_IN");
        expect(out.message.length).toBeGreaterThan(10);
      }
    }
    expect(rig.fake.callCount("messages.send")).toBe(0);
    expect(await count(rig.db, "select count(*)::int as n from sends where status = 'queued'")).toBe(3);
    expect((await getCaptureView(rig.db, rig.mailboxId, { nowMs: rig.clock.now })).state).toBe("bad");
  });
});
