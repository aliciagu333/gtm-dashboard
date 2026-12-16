// EM-71 (home BP-11): a mailto unsubscribe or a "STOP" reply missed. Both are caught by code at
// one reply check (no AI) and suppress the person; anything still queued to them in the outbox is
// cancelled. (BP-12a re-tests that canSend refuses later sends; BP-13 adds the 48 h confirmation.)
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, ALLOWLIST, TEST_RECIPIENT, ZONE, type MailRig } from "../support/mail";
import { createSuppressionChecker } from "../support/seams";
import { queueSend, processSend, getSend } from "@/lib/send/outbox";
import { startSendSession } from "@/lib/send/session";
import { runReplyCheck } from "@/lib/mail/reply-check";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

async function sentTo(r: MailRig, to: string) {
  await runReplyCheck(r.db, r.mailboxId, { gmail: r.gmail, nowMs: r.clock.now });
  const s = await startSendSession(r.db, r.ctx, { clicked: true, token: r.token, lease: { deviceId: "d", deviceName: "d", heartbeatAtMs: r.clock.now }, deviceId: "d", nowMs: r.clock.now, zone: ZONE, gmail: r.gmail, mailboxId: r.mailboxId });
  if (!s.ok) throw new Error(s.message);
  const q = await queueSend(r.db, { ws: r.ws, mailboxId: r.mailboxId, to, subject: "Hi", text: "Hi", sendKey: `test:${to}:1` }, { nowMs: r.clock.now });
  await processSend(r.db, q.sendId, { gmail: r.gmail, session: s.session, token: r.token, appEnv: "development", allowlist: ALLOWLIST, nowMs: r.clock.now, zone: ZONE });
  const next = await queueSend(r.db, { ws: r.ws, mailboxId: r.mailboxId, to, subject: "Hi again", text: "Hi", sendKey: `test:${to}:2` }, { nowMs: r.clock.now });
  return { first: q, next };
}

describe("EM-71 mailto opt-out and STOP reply both suppress within one check", () => {
  it("a mailto opt-out (subject unsubscribe, new thread) and a STOP reply each suppress at the next check", async () => {
    rig = await mailRig();
    const a = await sentTo(rig, TEST_RECIPIENT);
    const b = await sentTo(rig, "lee@example.com");
    rig.clock.now += 20_000;
    rig.fake.deliver({ from: TEST_RECIPIENT, subject: "unsubscribe", body: "" });
    rig.fake.deliver({ from: "lee@example.com", subject: "Re: Hi", body: "STOP", inReplyTo: b.first.messageId });
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const checker = createSuppressionChecker(rig.db);
    expect(await checker.isSuppressed(rig.ws, { email: TEST_RECIPIENT })).toBe(true);
    expect(await checker.isSuppressed(rig.ws, { email: "lee@example.com" })).toBe(true);
    expect((await getSend(rig.db, a.next.sendId)).status).toBe("cancelled");
    expect((await getSend(rig.db, b.next.sendId)).status).toBe("cancelled");
    const reasons = await rig.db.query<{ reason: string }>("select reason from suppression_global order by reason");
    expect(reasons.rows.map((r) => r.reason).sort()).toEqual(["reply_opt_out", "unsubscribe_link"]);
  });
});
