// EM-15 (home BP-11): Reply-To differing from From loses replies. Browser-first (D118): Reply-To
// always equals From, and a prospect who writes to the From address fresh (not on our thread)
// is still matched by address at the reply check.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, ALLOWLIST, TEST_RECIPIENT, ZONE, type MailRig } from "../support/mail";
import { queueSend, processSend } from "@/lib/send/outbox";
import { startSendSession } from "@/lib/send/session";
import { runReplyCheck } from "@/lib/mail/reply-check";
import { listUnsubscribeHeader } from "@/lib/compliance/optout";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

describe("EM-15 Reply-To equals From; a fresh email from the prospect is still captured", () => {
  it("Reply-To = From on the sent message, and a new-thread email from the prospect is matched", async () => {
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await startSendSession(rig.db, rig.ctx, { clicked: true, token: rig.token, lease: { deviceId: "d", deviceName: "d", heartbeatAtMs: rig.clock.now }, deviceId: "d", nowMs: rig.clock.now, zone: ZONE, gmail: rig.gmail, mailboxId: rig.mailboxId });
    if (!s.ok) throw new Error(s.message);
    const q = await queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: TEST_RECIPIENT, subject: "Hi", text: "Hi", sendKey: "test:em15" }, { nowMs: rig.clock.now });
    await processSend(rig.db, q.sendId, { gmail: rig.gmail, session: s.session, token: rig.token, appEnv: "development", allowlist: ALLOWLIST, nowMs: rig.clock.now, zone: ZONE });
    const h = rig.fake.sentWithMessageId(q.messageId)[0].headers;
    expect(h["reply-to"]).toBe(h.from);
    expect(h["list-unsubscribe"]).toBe(listUnsubscribeHeader("founder@example.com"));
    rig.clock.now += 60_000;
    rig.fake.deliver({ from: `Dana <${TEST_RECIPIENT}>`, subject: "Different subject, new thread", body: "Saw your email, call me" });
    const r = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r.replies.map((x) => x.from)).toContain(TEST_RECIPIENT);
  });
});
