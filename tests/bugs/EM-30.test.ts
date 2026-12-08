// EM-30 (BP-15, also BP-11): a reply Gmail files in Spam is found by BP-03e's Inbox + Spam check
// and reaches the same stop and the same reply card within 5 minutes. Runs on BP-03e's fake
// Gmail and real adapter (tests/support/mail.ts), then BP-15's reply handling.
import { describe, expect, it, afterEach } from "vitest";
import { mailRig, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, type MailRig } from "../support/mail";
import { queueSend, processSend } from "@/lib/send/outbox";
import { startSendSession } from "@/lib/send/session";
import { runReplyCheck, CHECK_INTERVAL_MS } from "@/lib/mail/reply-check";
import { processCapturedReplies } from "@/lib/replies/handle";
import { replyCards } from "@/lib/replies/cards";
import { fakeAnthropic } from "../support/replies";
import { createFakeSuppression } from "../support/contracts/suppression";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

async function sentFirstTouch(r: MailRig) {
  await runReplyCheck(r.db, r.mailboxId, { gmail: r.gmail, nowMs: r.clock.now });
  const s = await startSendSession(r.db, r.ctx, {
    clicked: true,
    token: r.token,
    lease: { deviceId: "laptop", deviceName: "laptop", heartbeatAtMs: r.clock.now },
    deviceId: "laptop",
    nowMs: r.clock.now,
    zone: ZONE,
    gmail: r.gmail,
    mailboxId: r.mailboxId,
  });
  if (!s.ok) throw new Error(s.message);
  const first = await queueSend(r.db, { ws: r.ws, mailboxId: r.mailboxId, to: TEST_RECIPIENT, subject: "Hello", text: "Hi Dana", sendKey: "test:first" }, { nowMs: r.clock.now });
  const res = await processSend(r.db, first.sendId, { gmail: r.gmail, session: s.session, token: r.token, appEnv: "development" as const, allowlist: ALLOWLIST, nowMs: r.clock.now, zone: ZONE });
  expect(res.result).toBe("sent");
  return first;
}

describe("EM-30 replies in Spam", () => {
  for (const folder of ["INBOX", "SPAM"] as const) {
    it(`a reply filed in ${folder} gets a reply card within 5 minutes of arrival`, async () => {
      rig = await mailRig();
      const first = await sentFirstTouch(rig);
      const arrived = rig.clock.now;
      rig.fake.deliver({ from: `Dana <${TEST_RECIPIENT}>`, inReplyTo: first.messageId, folder, body: "Can we talk Thursday?" });
      rig.clock.now += CHECK_INTERVAL_MS;
      const check = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
      expect(check.replies).toHaveLength(1);
      const model = fakeAnthropic();
      const done = await processCapturedReplies(rig.db, { ai: model.deps, suppressor: createFakeSuppression(), nowMs: rig.clock.now, zone: ZONE, bookingUrl: null });
      expect(done).toHaveLength(1);
      expect(rig.clock.now - arrived).toBeLessThanOrEqual(5 * MIN);
      const cards = await replyCards(rig.db);
      expect(cards.map((c) => c.replyId)).toContain(check.replies[0].replyId);
    });
  }
});
