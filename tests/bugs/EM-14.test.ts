// EM-14 (home BP-11): From must be the signed-in founder's address or an alias Gmail lists as
// verified. Browser-first (D118, D440): the alias list comes from users.settings.sendAs.list
// (gmail.readonly), not a capture inbox. An unverified alias is refused; a verified one is
// what Gmail receives in From.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, ALLOWLIST, TEST_RECIPIENT, ZONE, FOUNDER, type MailRig } from "../support/mail";
import { checkSendingAddress, setSendingAddress } from "@/lib/setup/inbox";
import { queueSend, processSend } from "@/lib/send/outbox";
import { startSendSession } from "@/lib/send/session";
import { runReplyCheck } from "@/lib/mail/reply-check";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

describe("EM-14 From is the founder's address or a verified alias", () => {
  it("a pending (unverified) alias is refused with guidance", () => {
    const r = checkSendingAddress({ address: "sales@example.com", signedInEmail: FOUNDER, verifiedAliases: ["hello@example.com"] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/gmail|verified|alias|your address/i);
  });

  it("with a verified alias chosen, the message Gmail receives has that alias in From", async () => {
    rig = await mailRig();
    const set = await setSendingAddress(rig.db, rig.ctx, { mailboxId: rig.mailboxId, address: "hello@example.com", signedInEmail: FOUNDER, verifiedAliases: ["hello@example.com"], idempotencyId: "em14" });
    expect(set.ok).toBe(true);
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await startSendSession(rig.db, rig.ctx, { clicked: true, token: rig.token, lease: { deviceId: "d", deviceName: "d", heartbeatAtMs: rig.clock.now }, deviceId: "d", nowMs: rig.clock.now, zone: ZONE, gmail: rig.gmail, mailboxId: rig.mailboxId });
    if (!s.ok) throw new Error(s.message);
    const q = await queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: TEST_RECIPIENT, subject: "Hi", text: "Hi", sendKey: "test:em14" }, { nowMs: rig.clock.now });
    await processSend(rig.db, q.sendId, { gmail: rig.gmail, session: s.session, token: rig.token, appEnv: "development", allowlist: ALLOWLIST, nowMs: rig.clock.now, zone: ZONE });
    const sent = rig.fake.sentWithMessageId(q.messageId);
    expect(sent[0].headers.from.toLowerCase()).toContain("hello@example.com");
    expect(sent[0].headers["reply-to"].toLowerCase()).toContain("hello@example.com");
  });
});
