// EM-30 re-test for BP-11 (home BP-15): an opt-out that lands in Spam is treated exactly like one
// in the Inbox: the person is suppressed and their unsent steps stop at the same check.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, ALLOWLIST, TEST_RECIPIENT, ZONE, type MailRig } from "../support/mail";
import { seedOutreach, stepStatus } from "../support/outreach";
import { createSuppressionChecker } from "../support/seams";
import { queueSend, processSend } from "@/lib/send/outbox";
import { startSendSession } from "@/lib/send/session";
import { runReplyCheck } from "@/lib/mail/reply-check";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

describe("EM-30 an opt-out in Spam is not missed", () => {
  it("\"unsubscribe\" delivered to Spam suppresses and stops the account's unsent steps", async () => {
    rig = await mailRig();
    const o = await seedOutreach(rig.db, { approve: true, people: [{ email: TEST_RECIPIENT }], steps: [{ status: "scheduled" }, {}] });
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await startSendSession(rig.db, rig.ctx, { clicked: true, token: rig.token, lease: { deviceId: "d", deviceName: "d", heartbeatAtMs: rig.clock.now }, deviceId: "d", nowMs: rig.clock.now, zone: ZONE, gmail: rig.gmail, mailboxId: rig.mailboxId });
    if (!s.ok) throw new Error(s.message);
    const q = await queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: TEST_RECIPIENT, subject: "Hi", text: "Hi", sendKey: "test:em30" }, { nowMs: rig.clock.now });
    await processSend(rig.db, q.sendId, { gmail: rig.gmail, session: s.session, token: rig.token, appEnv: "development", allowlist: ALLOWLIST, nowMs: rig.clock.now, zone: ZONE });
    rig.clock.now += 30_000;
    rig.fake.deliver({ from: TEST_RECIPIENT, subject: "Re: Hi", body: "unsubscribe", folder: "SPAM", inReplyTo: q.messageId });
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(await createSuppressionChecker(rig.db).isSuppressed(rig.ws, { email: TEST_RECIPIENT })).toBe(true);
    expect(await stepStatus(rig.db, o.steps[0].id)).toBe("cancelled");
    expect(await stepStatus(rig.db, o.steps[1].id)).toBe("cancelled");
  });
});
