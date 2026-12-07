// BP-03e acceptance: the outbox sends an email at most once (GC-B6), proves it by finding our
// Message-ID in Sent, never resends on its own, refuses non-test recipients outside production
// (BR-6) and sends nothing without that day's "Start sending" click (send sessions).
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, type MailRig } from "../support/mail";
import { queueSend, processSend, getSend, reapStaleSending, reconcileSends, RECONCILE_WINDOW_MS } from "@/lib/send/outbox";
import { startSendSession, type SendSession } from "@/lib/send/session";
import { runReplyCheck } from "@/lib/mail/reply-check";
import { buildRawMessage } from "@/lib/mail/mime";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

const lease = (deviceId: string, at: number) => ({ deviceId, deviceName: deviceId, heartbeatAtMs: at });

async function ready(r: MailRig): Promise<SendSession> {
  // First full check makes capture healthy; then the founder presses "Start sending".
  const first = await runReplyCheck(r.db, r.mailboxId, { gmail: r.gmail, nowMs: r.clock.now });
  expect(first.ok).toBe(true);
  const s = await startSendSession(r.db, r.ctx, {
    clicked: true,
    token: r.token,
    lease: lease("laptop", r.clock.now),
    deviceId: "laptop",
    nowMs: r.clock.now,
    zone: ZONE,
    gmail: r.gmail,
    mailboxId: r.mailboxId,
  });
  if (!s.ok) throw new Error(`session refused: ${s.message}`);
  return s.session;
}

function deps(r: MailRig, session: SendSession | null, extra: Partial<Parameters<typeof processSend>[2]> = {}) {
  return {
    gmail: r.gmail,
    session,
    token: r.token,
    appEnv: "development" as const,
    allowlist: ALLOWLIST,
    nowMs: r.clock.now,
    zone: ZONE,
    ...extra,
  };
}

async function queueOne(r: MailRig, key = "test:hello-1", to = TEST_RECIPIENT) {
  return queueSend(r.db, { ws: r.ws, mailboxId: r.mailboxId, to, subject: "Hello", text: "Hi Dana", sendKey: key }, { nowMs: r.clock.now });
}

describe("BP-03e send once: a crash after Gmail accepts never produces a second email (GC-B6)", () => {
  it("the tab closes before saving: the row becomes send_unknown, the Sent search finds it, no resend", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given Gmail accepts a send and the tab closes before saving Then exactly one email exists"
    rig = await mailRig();
    const session1 = await ready(rig);
    const { sendId, messageId } = await queueOne(rig);

    // Gmail accepts, then the answer is lost (the tab closed / the browser crashed mid-call).
    rig.fake.failNext("messages.send", { kind: "accept_then_throw" });
    const out = await processSend(rig.db, sendId, deps(rig, session1));
    expect(out.result).toBe("send_unknown");
    expect(rig.fake.sendCount()).toBe(1);

    // Reopen: a new session reaps anything left mid-send and reconciles by Message-ID in Sent.
    rig.clock.now += 2 * MIN;
    rig.token = { ...rig.token, expiresAtMs: rig.clock.now + 60 * MIN };
    const session2 = await ready(rig);
    await reapStaleSending(rig.db, { currentSessionId: session2.id, nowMs: rig.clock.now });
    const rec = await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now });
    expect(rec.confirmed).toBe(1);

    const row = await getSend(rig.db, sendId);
    expect(row.status).toBe("sent");
    expect(row.proofSource).toBe("sent_folder");
    expect(row.messageId).toBe(messageId);
    // Processing it again is a no-op: exactly one email exists in Gmail.
    await processSend(rig.db, sendId, deps(rig, session2));
    expect(rig.fake.sendCount()).toBe(1);
    expect(rig.fake.sentWithMessageId(messageId)).toHaveLength(1);
  });

  it("a row left in sending by an earlier session becomes send_unknown on open and is never resent", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "a SENDING row older than the session becomes send_unknown"
    rig = await mailRig();
    const session1 = await ready(rig);
    const { sendId, messageId } = await queueOne(rig);
    // The earlier session got as far as Gmail accepting the message, then the laptop slept.
    await rig.db.query("update sends set status = 'sending', attempted_at = to_timestamp($2::double precision / 1000), session_id = $3 where id = $1", [
      sendId,
      rig.clock.now,
      session1.id,
    ]);
    rig.fake.putSent(buildRawMessage({ from: rig.token.email, to: TEST_RECIPIENT, subject: "Hello", text: "Hi Dana", messageId, gtmId: sendId, dateMs: rig.clock.now }));

    rig.clock.now += 30 * MIN;
    rig.token = { ...rig.token, expiresAtMs: rig.clock.now + 60 * MIN };
    const session2 = await ready(rig);
    const reaped = await reapStaleSending(rig.db, { currentSessionId: session2.id, nowMs: rig.clock.now });
    expect(reaped).toBe(1);
    expect((await getSend(rig.db, sendId)).status).toBe("send_unknown");
    await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now });
    expect((await getSend(rig.db, sendId)).status).toBe("sent");
    expect(rig.fake.callCount("messages.send")).toBe(0);
  });
});

describe("BP-03e Sent search lag (EM-70)", () => {
  it("found only on the third try: marked sent and never resent", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given the Sent search finds the message only on its third try Then it is marked sent and never resent"
    rig = await mailRig();
    const session = await ready(rig);
    const { sendId } = await queueOne(rig);
    rig.fake.failNext("messages.send", { kind: "accept_then_503" });
    expect((await processSend(rig.db, sendId, deps(rig, session))).result).toBe("send_unknown");

    rig.fake.sentSearchLag = 2; // the first two Message-ID searches miss
    for (let i = 0; i < 3; i++) {
      rig.clock.now += 1 * MIN;
      await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now });
    }
    const row = await getSend(rig.db, sendId);
    expect(row.status).toBe("sent");
    expect(row.proofSource).toBe("sent_folder");
    expect(rig.fake.sendCount()).toBe(1);
  });

  it("not found within 10 minutes: stays send_unknown for the Owner, still never resent", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "reconcile by Sent search with retries up to 10 minutes"
    rig = await mailRig();
    const session = await ready(rig);
    const { sendId } = await queueOne(rig);
    rig.fake.failNext("messages.send", { status: 503 }); // Gmail answered 503 and did not keep it
    expect((await processSend(rig.db, sendId, deps(rig, session))).result).toBe("send_unknown");
    rig.clock.now += RECONCILE_WINDOW_MS + MIN;
    const rec = await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now });
    expect(rec.needsOwner).toBe(1);
    const row = await getSend(rig.db, sendId);
    expect(row.status).toBe("send_unknown");
    expect(row.needsOwner).toBe(true);
    expect(rig.fake.callCount("messages.send")).toBe(1);
  });
});

describe("BP-03e permanent errors (EM-06)", () => {
  it("a domain-policy 403 fails the send with the reason and is not retried", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given a domain-policy 403 Then the send is failed_not_sent with the reason and not retried"
    rig = await mailRig();
    const session = await ready(rig);
    const { sendId } = await queueOne(rig);
    rig.fake.failNext("messages.send", {
      status: 403,
      body: { error: { code: 403, message: "Mail service not enabled", errors: [{ reason: "domainPolicy" }] } },
    });
    const out = await processSend(rig.db, sendId, deps(rig, session));
    expect(out.result).toBe("failed_not_sent");
    const row = await getSend(rig.db, sendId);
    expect(row.status).toBe("failed_not_sent");
    expect(row.failureReason).toBe("MAILBOX_BLOCKED_BY_ADMIN");
    await processSend(rig.db, sendId, deps(rig, session));
    expect(rig.fake.callCount("messages.send")).toBe(1);
  });
});

describe("BP-03e pre-send Sent search (ARCHITECTURE §1 item 5, DB-114)", () => {
  it("a queued send whose Message-ID is already in Sent is marked sent without a send call", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given a queued send whose Message-ID is already in Sent When the worker picks it up Then it is marked sent (proof_source sent_folder) and Gmail receives no send call"
    rig = await mailRig();
    const session = await ready(rig);
    const { sendId, messageId } = await queueOne(rig);
    // Another device (or an earlier attempt) already sent it.
    rig.fake.putSent(buildRawMessage({ from: rig.token.email, to: TEST_RECIPIENT, subject: "Hello", text: "Hi Dana", messageId, gtmId: sendId, dateMs: rig.clock.now }));
    const out = await processSend(rig.db, sendId, deps(rig, session));
    expect(out.result).toBe("already_sent");
    const row = await getSend(rig.db, sendId);
    expect(row.status).toBe("sent");
    expect(row.proofSource).toBe("sent_folder");
    expect(rig.fake.callCount("messages.send")).toBe(0);
  });
});

describe("BP-03e test recipients outside production (BR-6, JOB-11)", () => {
  it("a staging send to an address not on the list is refused before the Gmail call", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given a staging build When a send targets an address not in the test-recipient list Then it is refused before the Gmail call"
    rig = await mailRig();
    const session = await ready(rig);
    const callsBefore = rig.fake.calls.length;
    const { sendId } = await queueOne(rig, "test:stranger", "real.prospect@acme.example");
    const out = await processSend(rig.db, sendId, deps(rig, session, { appEnv: "staging" }));
    expect(out.result).toBe("refused");
    expect(rig.fake.calls.length).toBe(callsBefore); // not even a reply check or Sent search
    expect(rig.fake.callCount("messages.send")).toBe(0);
    expect((await getSend(rig.db, sendId)).status).toBe("failed_not_sent");
  });
});

describe("BP-03e send sessions: nothing sends without that day's click", () => {
  it("items due with no click today wait until Start sending is pressed", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Given no click today When items are due Then nothing sends until"
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const { sendId } = await queueOne(rig);
    const noSession = await processSend(rig.db, sendId, deps(rig, null));
    expect(noSession.result).toBe("waiting");
    expect(rig.fake.callCount("messages.send")).toBe(0);

    // A session started yesterday does not count today.
    const yesterday = await startSendSession(rig.db, rig.ctx, {
      clicked: true,
      token: rig.token,
      lease: lease("laptop", rig.clock.now),
      deviceId: "laptop",
      nowMs: rig.clock.now - 24 * 60 * MIN,
      zone: ZONE,
      gmail: rig.gmail,
      mailboxId: rig.mailboxId,
    });
    expect(yesterday.ok).toBe(true);
    if (yesterday.ok) expect((await processSend(rig.db, sendId, deps(rig, yesterday.session))).result).toBe("waiting");
    const noClick = await startSendSession(rig.db, rig.ctx, {
      clicked: false,
      token: rig.token,
      lease: lease("laptop", rig.clock.now),
      deviceId: "laptop",
      nowMs: rig.clock.now,
      zone: ZONE,
      gmail: rig.gmail,
      mailboxId: rig.mailboxId,
    });
    expect(noClick.ok).toBe(false);
    expect(rig.fake.callCount("messages.send")).toBe(0);

    const session = await ready(rig);
    const out = await processSend(rig.db, sendId, deps(rig, session));
    expect(out.result).toBe("sent");
    expect(rig.fake.sendCount()).toBe(1);
    expect(await count(rig.db, "select count(*)::int as n from audit_log where action = 'send.session.start'")).toBeGreaterThanOrEqual(1);
  });

  it("only the device holding the sending lock can start a session (DB-114)", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "holding the BP-01b sending lock"
    rig = await mailRig();
    const r = await startSendSession(rig.db, rig.ctx, {
      clicked: true,
      token: rig.token,
      lease: lease("phone", rig.clock.now - 10_000),
      deviceId: "laptop",
      nowMs: rig.clock.now,
      zone: ZONE,
      gmail: rig.gmail,
      mailboxId: rig.mailboxId,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("lock_elsewhere");
  });
});
