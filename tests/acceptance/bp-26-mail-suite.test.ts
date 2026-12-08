// BP-26 acceptance (tests-first, tests-ahead draft): the BP-03e–BP-13 mail rows as ONE contract
// suite run against the fake Gmail and the fake Outlook (prompt step 1; SEC-48 "one mail adapter
// so switching providers is a config change"). Every assertion is shared; tests/support/
// mail-providers.ts is the only place that knows which provider is underneath.
//
// Rows re-run here: GC-B6 / EM-01 / JOB-08 (accepted then the tab closes), EM-70 (Sent search lag),
// DB-114 (already in Sent: no send call), F-S5-12 (reply in Inbox or Junk/Spam stops sends), EM-69
// (reply 1 s before a send), capture healthy only after the first full check, SEC-48 / EM-22
// (revoked grant), EM-72 (throttled checks), BR-6 (staging allowlist), EM-06 (policy 403),
// EM-73 (expired checkpoint), EM-71 (STOP reply in Junk/Spam).
import { describe, it, expect, afterEach } from "vitest";
import { PROVIDERS, providerRig, type ProviderRig } from "../support/mail-providers";
import { createSuppressionChecker } from "../support/seams-bp26";

let rig: ProviderRig | null = null;
afterEach(async () => {
  await rig?.close();
  rig = null;
});

describe.each(PROVIDERS)("mail contract suite on the %s fake (BP-26 step 1, SEC-48)", (provider) => {
  it("sends exactly one email carrying X-GTM-Id, proved from the Sent folder, with provider-neutral ids", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "passes the same send, capture, health, duplicate-send and expired-checkpoint tests as Gmail against the Outlook fake (F-S4-01)"
    rig = await providerRig(provider);
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:one" });
    const out = await rig.process(q.sendId);
    expect(out.result).toBe("sent");
    expect(rig.sent()).toHaveLength(1);
    expect(rig.sent()[0].gtmId).toBe(q.messageId);
    const row = await rig.sendRow(q.sendId);
    expect(row.status).toBe("sent");
    expect(row.proof_source).toBe("sent_folder");
    expect(row.provider_message_id).toBeTruthy();
    expect(row.provider_thread_id).toBeTruthy();
  });

  it("accepted then the tab closes: the row becomes send_unknown, the Sent search proves it, and it is never resent (GC-B6, EM-01, JOB-08)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Outlook through the same mail adapter re-runs every BP-03e to BP-13 mail row against an Outlook fake"
    rig = await providerRig(provider);
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:crash" });
    rig.fault("accept_then_drop");
    const out = await rig.process(q.sendId);
    expect(out.result).toBe("send_unknown");
    expect((await rig.sendRow(q.sendId)).status).toBe("send_unknown");
    rig.clock.now += 60_000;
    const r = await rig.reconcile(q.sendId);
    expect(r.status).toBe("sent");
    expect((await rig.sendRow(q.sendId)).proof_source).toBe("sent_folder");
    expect(rig.sendCalls()).toBe(1);
    expect(rig.sent()).toHaveLength(1);
  });

  it("the Sent search finds the message only on its third try: marked sent, never resent (EM-70)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "proof of send and the pre-send duplicate check scan recent Sent Items for that header (proof_source sent_folder)"
    rig = await providerRig(provider);
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:lag" });
    rig.lagSentSearch(2);
    await rig.process(q.sendId);
    for (let i = 0; i < 3 && (await rig.sendRow(q.sendId)).status !== "sent"; i++) {
      rig.clock.now += 2 * 60_000;
      await rig.reconcile(q.sendId);
    }
    expect((await rig.sendRow(q.sendId)).status).toBe("sent");
    expect(rig.sendCalls()).toBe(1);
  });

  it("a queued send whose id is already in Sent is marked sent with no send call (DB-114)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "the pre-send duplicate check scan recent Sent Items for that header"
    rig = await providerRig(provider);
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:dup" });
    rig.putInSent({ to: rig.recipient, subject: "Support onboarding", messageId: q.messageId });
    const out = await rig.process(q.sendId);
    expect(out.result).toBe("sent");
    expect(rig.sendCalls()).toBe(0);
    expect((await rig.sendRow(q.sendId)).proof_source).toBe("sent_folder");
  });

  for (const folder of ["inbox", "junk"] as const) {
    it(`a reply in ${folder === "junk" ? "Junk/Spam" : "the Inbox"} stops the next send to that person (F-S5-12)`, async () => {
      // @spec: prompts/BP-26-sending-reply-extras.md "Replies come from the Inbox and Junk Email folders by delta query"
      rig = await providerRig(provider);
      await rig.check();
      const q1 = await rig.queue({ sendKey: `bp26:r1:${folder}` });
      await rig.process(q1.sendId);
      const q2 = await rig.queue({ sendKey: `bp26:r2:${folder}`, subject: "Following up" });
      rig.clock.now += 30_000;
      rig.deliverReply({ from: rig.recipient, body: "Thanks, tell me more.", folder, to: rig.sent()[0] });
      await rig.check();
      const out = await rig.process(q2.sendId);
      expect(out.result).not.toBe("sent");
      expect(rig.sent()).toHaveLength(1);
    });
  }

  it("a reply arriving 1 second before a due send is found by the fresh pre-send check and the send is cancelled (EM-69)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "the fresh check before every send (EM-69) stays mandatory"
    rig = await providerRig(provider);
    await rig.check();
    const q1 = await rig.queue({ sendKey: "bp26:em69:1" });
    await rig.process(q1.sendId);
    const q2 = await rig.queue({ sendKey: "bp26:em69:2", subject: "Following up" });
    rig.clock.now += 59_000;
    rig.deliverReply({ from: rig.recipient, body: "Not now, thanks.", folder: "inbox", to: rig.sent()[0] });
    rig.clock.now += 1_000;
    const out = await rig.process(q2.sendId); // no runReplyCheck in between: the send path must check
    expect(out.result).not.toBe("sent");
    expect(rig.sendCalls()).toBe(1);
  });

  it("a newly connected mailbox shows checking and turns healthy only after the first full check", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "passes the same send, capture, health"
    rig = await providerRig(provider);
    expect((await rig.health()).status).toBe("checking");
    expect((await rig.check()).ok).toBe(true);
    expect((await rig.health()).status).toBe("healthy");
  });

  it("a revoked grant turns capture bad, pauses sending with a named reason, and loses nothing (SEC-48, EM-22)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "passes the same send, capture, health"
    rig = await providerRig(provider);
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:revoked" });
    rig.fault("revoked");
    expect((await rig.check()).ok).toBe(false);
    const h = await rig.health();
    expect(h.status).toBe("bad");
    expect(h.line.length).toBeGreaterThan(0);
    expect(h.line).not.toMatch(/\b(401|InvalidAuthenticationToken|invalid_grant|AADSTS)\b/);
    const out = await rig.process(q.sendId);
    expect(out.result).not.toBe("sent");
    const row = await rig.sendRow(q.sendId);
    expect(["queued", "failed_not_sent"]).toContain(row.status); // still there, never lost
    const paused = await rig.db.query<{ paused_reason: string | null }>("select paused_reason from mailboxes where id = $1", [rig.mailboxId]);
    expect(paused.rows[0].paused_reason).toBeTruthy();
  });

  it("a throttled check backs off and the health line says checking paused (EM-72)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "passes the same send, capture, health"
    rig = await providerRig(provider);
    await rig.check();
    rig.fault("throttle");
    expect((await rig.check()).ok).toBe(false);
    expect((await rig.health()).line).toMatch(/checking paused/i);
    expect((await rig.health()).status).not.toBe("healthy");
  });

  it("on staging a recipient outside the test allowlist is refused before any provider call (BR-6)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Every new path goes through the same send gate, caps, suppression and Owner approval as email"
    rig = await providerRig(provider);
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:staging", to: "real.prospect@brightwell.example.com" });
    const out = await rig.process(q.sendId, { appEnv: "staging" });
    expect(out.result).not.toBe("sent");
    expect(rig.sendCalls()).toBe(0);
  });

  it("a domain-policy 403 makes the send failed_not_sent with the reason, never retried (EM-06)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Every new path goes through the same send gate"
    rig = await providerRig(provider);
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:403" });
    rig.fault("policy_403");
    const out = await rig.process(q.sendId);
    expect(out.result).toBe("failed_not_sent");
    expect((await rig.sendRow(q.sendId)).status).toBe("failed_not_sent");
    rig.clock.now += 10 * 60_000;
    await rig.check();
    expect(rig.sendCalls()).toBe(1);
  });

  it("an expired checkpoint runs a full scan since the last good check: the reply is found and capture is healthy only after (EM-73)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "an expired delta link triggers a full scan since the last good check (EM-73 re-test)"
    rig = await providerRig(provider);
    await rig.check();
    const q1 = await rig.queue({ sendKey: "bp26:em73:1" });
    await rig.process(q1.sendId);
    await rig.check();
    rig.clock.now += 7 * 24 * 3600_000; // a week away
    rig.deliverReply({ from: rig.recipient, body: "Sounds good, call me.", folder: "junk", to: rig.sent()[0] });
    rig.fault("checkpoint_expired");
    const q2 = await rig.queue({ sendKey: "bp26:em73:2", subject: "Following up" });
    const r = await rig.check();
    expect(r.ok).toBe(true);
    expect((await rig.health()).status).toBe("healthy");
    expect((await rig.process(q2.sendId)).result).not.toBe("sent");
    expect(rig.sent()).toHaveLength(1);
  });

  it("a STOP reply in Junk/Spam suppresses the person at the next check, by code (EM-71)", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Outlook through the same mail adapter re-runs every BP-03e to BP-13 mail row against an Outlook fake"
    rig = await providerRig(provider);
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:stop" });
    await rig.process(q.sendId);
    rig.clock.now += 30_000;
    rig.deliverReply({ from: rig.recipient, body: "STOP", folder: "junk", to: rig.sent()[0] });
    await rig.check();
    expect(await createSuppressionChecker(rig.db).isSuppressed(rig.ws, { email: rig.recipient })).toBe(true);
  });
});
