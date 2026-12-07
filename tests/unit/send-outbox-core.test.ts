// Unit tests for the send outbox (D333: src/lib/send/outbox.ts is in the mutation safety core).
// Every branch of "send at most once" is pinned by outcome, row state, audit and Gmail calls:
// queueing, each status a row can be in, every refusal before the one send call, each Gmail
// error after it, the stale-sending reaper, the Sent reconcile and the Owner's decision.
import { describe, it, expect, afterEach } from "vitest";
import { mailRig, count, ALLOWLIST, TEST_RECIPIENT, ZONE, MIN, type MailRig } from "../support/mail";
import {
  queueSend,
  processSend,
  getSend,
  reapStaleSending,
  reconcileSends,
  unconfirmedSends,
  decideUnknown,
  RECONCILE_WINDOW_MS,
  SENDING_STALE_MS,
} from "@/lib/send/outbox";
import { startSendSession, type SendSession } from "@/lib/send/session";
import { runReplyCheck } from "@/lib/mail/reply-check";
import { getMailbox, pauseMailbox } from "@/lib/mail/mailbox";
import { MailHeaderError } from "@/lib/mail/mime";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

async function ready(r: MailRig): Promise<SendSession> {
  const first = await runReplyCheck(r.db, r.mailboxId, { gmail: r.gmail, nowMs: r.clock.now });
  if (!first.ok) throw new Error("first check failed");
  const s = await startSendSession(r.db, r.ctx, {
    clicked: true,
    token: r.token,
    lease: { deviceId: "laptop", deviceName: "Laptop", heartbeatAtMs: r.clock.now },
    deviceId: "laptop",
    nowMs: r.clock.now,
    zone: ZONE,
    gmail: r.gmail,
    mailboxId: r.mailboxId,
  });
  if (!s.ok) throw new Error(s.message);
  return s.session;
}

function deps(r: MailRig, session: SendSession | null, extra: Partial<Parameters<typeof processSend>[2]> = {}) {
  return { gmail: r.gmail, session, token: r.token, appEnv: "development" as const, allowlist: ALLOWLIST, nowMs: r.clock.now, zone: ZONE, ...extra };
}

async function queueOne(r: MailRig, key = "test:one", to = TEST_RECIPIENT) {
  return queueSend(r.db, { ws: r.ws, mailboxId: r.mailboxId, to, subject: "Hello", text: "Hi Dana", sendKey: key }, { nowMs: r.clock.now });
}

const audit = (r: MailRig, action: string) => count(r.db, "select count(*)::int as n from audit_log where action = $1", [action]);
const setStatus = (r: MailRig, id: string, sql: string, params: unknown[] = []) =>
  r.db.writeOnce(`test:${id}:${sql}:${params.join(",")}`, async (tx) => {
    await tx.query(sql, [id, ...params]);
  });

describe("queueSend", () => {
  it("creates one row with a fixed Message-ID, its content and an audit row", async () => {
    rig = await mailRig();
    const q = await queueSend(
      rig.db,
      { ws: rig.ws, mailboxId: rig.mailboxId, to: "  Dana@Example.com ", subject: "Hello", text: "Hi Dana", sendKey: "test:a", kind: "reply", threadId: "t1", inReplyTo: "<x@y>" },
      { nowMs: rig.clock.now },
    );
    expect(q.created).toBe(true);
    expect(q.messageId).toMatch(/^<gtm\.[^@]+@example\.com>$/);
    const row = await getSend(rig.db, q.sendId);
    expect(row).toMatchObject({ status: "queued", recipient: "dana@example.com", kind: "reply", threadId: "t1", inReplyTo: "<x@y>", messageId: q.messageId, sendKey: "test:a" });
    expect(row.attemptedAtMs).toBeNull();
    expect(row.needsOwner).toBe(false);
    expect(row.reconcileAttempts).toBe(0);
    const c = await rig.db.query<{ subject: string; body_text: string }>("select subject, body_text from send_contents where send_id = $1", [q.sendId]);
    expect(c.rows).toEqual([{ subject: "Hello", body_text: "Hi Dana" }]);
    expect(await audit(rig, "send.queued")).toBe(1);
  });

  it("the same send_key returns the same row and Message-ID", async () => {
    rig = await mailRig();
    const a = await queueOne(rig, "test:same");
    const b = await queueOne(rig, "test:same");
    expect(b).toEqual({ sendId: a.sendId, messageId: a.messageId, created: false });
    expect(await count(rig.db, "select count(*)::int as n from sends")).toBe(1);
    expect(await audit(rig, "send.queued")).toBe(1);
    const c = await queueOne(rig, "test:other");
    expect(c.created).toBe(true);
    expect(c.messageId).not.toBe(a.messageId);
  });

  it("defaults kind to first_touch", async () => {
    rig = await mailRig();
    const q = await queueOne(rig);
    const row = await getSend(rig.db, q.sendId);
    expect(row.kind).toBe("first_touch");
    expect(row.threadId).toBeNull();
    expect(row.inReplyTo).toBeNull();
  });

  it("refuses header injection in To or Subject", async () => {
    rig = await mailRig();
    await expect(queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: "a@b.com\nBcc: c@d.com", subject: "x", text: "y", sendKey: "k1" }, { nowMs: rig.clock.now })).rejects.toBeInstanceOf(MailHeaderError);
    await expect(queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: "a@b.com", subject: "x\r\nBcc: c@d.com", text: "y", sendKey: "k2" }, { nowMs: rig.clock.now })).rejects.toBeInstanceOf(MailHeaderError);
    expect(await count(rig.db, "select count(*)::int as n from sends")).toBe(0);
  });

  it("needs a connected mailbox", async () => {
    rig = await mailRig();
    await expect(
      queueSend(rig.db, { ws: rig.ws, mailboxId: "00000000-0000-0000-0000-000000000000", to: TEST_RECIPIENT, subject: "x", text: "y", sendKey: "k" }, { nowMs: rig.clock.now }),
    ).rejects.toThrow("queueSend: mailbox not connected");
  });

  it("getSend fails loudly for an unknown id", async () => {
    rig = await mailRig();
    await expect(getSend(rig.db, "00000000-0000-0000-0000-000000000000")).rejects.toThrow("not found");
  });
});

describe("processSend on rows that are not queued makes no Gmail call", () => {
  it("sent, cancelled, failed, unknown and sending", async () => {
    rig = await mailRig();
    const s = await ready(rig);
    const before = rig.fake.calls.length;
    const a = await queueOne(rig, "k-sent");
    await setStatus(rig, a.sendId, "update sends set status = 'sent', proof_source = 'owner_confirmed' where id = $1");
    expect(await processSend(rig.db, a.sendId, deps(rig, s))).toEqual({ result: "already_sent" });

    const b = await queueOne(rig, "k-cancel");
    await setStatus(rig, b.sendId, "update sends set status = 'cancelled', cancel_reason = 'reply' where id = $1");
    expect(await processSend(rig.db, b.sendId, deps(rig, s))).toEqual({ result: "cancelled", reason: "reply" });

    const c = await queueOne(rig, "k-failed");
    await setStatus(rig, c.sendId, "update sends set status = 'failed_not_sent', failure_reason = 'MAILBOX_BLOCKED_BY_ADMIN' where id = $1");
    expect(await processSend(rig.db, c.sendId, deps(rig, s))).toEqual({
      result: "failed_not_sent",
      code: "MAILBOX_BLOCKED_BY_ADMIN",
      message: "Your Google Workspace admin blocks this app from Gmail. Ask your admin to trust it.",
    });

    const c2 = await queueOne(rig, "k-failed-noreason");
    await setStatus(rig, c2.sendId, "update sends set status = 'failed_not_sent' where id = $1");
    expect(await processSend(rig.db, c2.sendId, deps(rig, s))).toEqual({ result: "failed_not_sent", code: "GMAIL_REFUSED", message: "Gmail refused this email. Nothing was sent." });

    const d = await queueOne(rig, "k-unknown");
    await setStatus(rig, d.sendId, "update sends set status = 'sending' where id = $1");
    expect(await processSend(rig.db, d.sendId, deps(rig, s))).toEqual({ result: "waiting", code: "IN_PROGRESS", message: "Sending now" });
    await setStatus(rig, d.sendId, "update sends set status = 'send_unknown' where id = $1");
    expect(await processSend(rig.db, d.sendId, deps(rig, s))).toEqual({ result: "send_unknown" });

    const e = await queueOne(rig, "k-cancel-noreason");
    await setStatus(rig, e.sendId, "update sends set status = 'cancelled' where id = $1");
    expect(await processSend(rig.db, e.sendId, deps(rig, s))).toEqual({ result: "cancelled", reason: "cancelled" });

    expect(rig.fake.calls.length).toBe(before);
  });
});

describe("processSend refusals before the send call", () => {
  it("a non-test recipient outside production fails before any Gmail call (BR-6)", async () => {
    rig = await mailRig();
    const s = await ready(rig);
    const before = rig.fake.calls.length;
    const q = await queueOne(rig, "k", "stranger@example.com");
    expect(await processSend(rig.db, q.sendId, deps(rig, s))).toEqual({
      result: "refused",
      code: "RECIPIENT_NOT_ALLOWED",
      message: "Outside the live site, emails go only to your own test addresses.",
    });
    expect((await getSend(rig.db, q.sendId)).failureReason).toBe("RECIPIENT_NOT_ALLOWED");
    expect((await getSend(rig.db, q.sendId)).status).toBe("failed_not_sent");
    expect(await audit(rig, "send.refused")).toBe(1);
    expect(rig.fake.calls.length).toBe(before);
  });

  it("no session: waits for Start sending", async () => {
    rig = await mailRig();
    await ready(rig);
    const q = await queueOne(rig);
    expect(await processSend(rig.db, q.sendId, deps(rig, null))).toEqual({ result: "waiting", code: "START_SENDING", message: "Press Start sending" });
    expect((await getSend(rig.db, q.sendId)).status).toBe("queued");
    expect(rig.fake.sendCount()).toBe(0);
  });

  it("a paused mailbox blocks with its own code, no reply check", async () => {
    rig = await mailRig();
    const s = await ready(rig);
    const q = await queueOne(rig);
    await pauseMailbox(rig.db, rig.mailboxId, "admin_blocked");
    const before = rig.fake.calls.length;
    const r = await processSend(rig.db, q.sendId, deps(rig, s));
    expect(r).toMatchObject({ result: "blocked", code: "MAILBOX_BLOCKED_BY_ADMIN" });
    expect(rig.fake.calls.length).toBe(before);
  });

  it("a failed reply check blocks the send (GC-C1)", async () => {
    rig = await mailRig();
    const s = await ready(rig);
    const q = await queueOne(rig);
    rig.fake.failNext("history.list", { status: 503 });
    expect(await processSend(rig.db, q.sendId, deps(rig, s))).toEqual({ result: "blocked", code: "REPLY_CAPTURE_UNHEALTHY", message: "Replies not checked" });
    expect(rig.fake.sendCount()).toBe(0);
    expect((await getSend(rig.db, q.sendId)).status).toBe("queued");
  });

  it("a reply from the recipient during the pre-send check cancels the send", async () => {
    rig = await mailRig();
    const s = await ready(rig);
    const q = await queueOne(rig);
    rig.clock.now += MIN;
    rig.fake.deliver({ from: TEST_RECIPIENT, subject: "Re: Hello", body: "Not interested" });
    const r = await processSend(rig.db, q.sendId, deps(rig, s, { nowMs: rig.clock.now }));
    expect(r.result).toBe("cancelled");
    expect(rig.fake.sendCount()).toBe(0);
  });

  it("can't search Sent first: blocked, nothing sent", async () => {
    rig = await mailRig();
    const s = await ready(rig);
    const q = await queueOne(rig);
    // The reply check's Spam search is the first messages.list; the Sent search is the second.
    rig.fake.failNext("messages.list", { status: 200, body: { messages: [] } });
    rig.fake.failNext("messages.list", { status: 503 });
    const r = await processSend(rig.db, q.sendId, deps(rig, s));
    expect(r).toEqual({ result: "blocked", code: "SENT_CHECK_FAILED", message: "Couldn't check your Sent folder first. We'll try again." });
    expect(rig.fake.sendCount()).toBe(0);
  });

  it("already in Sent (another device sent it): marked sent, no second send (DB-114)", async () => {
    rig = await mailRig();
    const s = await ready(rig);
    const q = await queueOne(rig);
    const { buildRawMessage } = await import("@/lib/mail/mime");
    rig.fake.putSent(buildRawMessage({ from: "founder@example.com", to: TEST_RECIPIENT, subject: "Hello", text: "Hi Dana", messageId: q.messageId, gtmId: q.sendId, dateMs: rig.clock.now }));
    expect(await processSend(rig.db, q.sendId, deps(rig, s))).toEqual({ result: "already_sent" });
    const row = await getSend(rig.db, q.sendId);
    expect(row).toMatchObject({ status: "sent", proofSource: "sent_folder", needsOwner: false });
    expect(row.gmailMessageId).not.toBeNull();
    expect(row.sentAtMs).toBe(rig.clock.now);
    expect(rig.fake.sendCount()).toBe(0);
    expect(await audit(rig, "send.found_in_sent")).toBe(1);
  });

  it("missing content fails as refused, never sends", async () => {
    rig = await mailRig();
    const s = await ready(rig);
    const q = await queueOne(rig);
    await rig.db.writeOnce("test:drop-content", async (tx) => {
      await tx.query("delete from send_contents where send_id = $1", [q.sendId]);
    });
    expect(await processSend(rig.db, q.sendId, deps(rig, s))).toEqual({ result: "failed_not_sent", code: "GMAIL_REFUSED", message: "Gmail refused this email. Nothing was sent." });
    expect(rig.fake.sendCount()).toBe(0);
  });
});

describe("processSend: the one send call", () => {
  it("sent, with the Sent proof, the attempt recorded under the session", async () => {
    rig = await mailRig();
    const s = await ready(rig);
    const q = await queueOne(rig);
    expect(await processSend(rig.db, q.sendId, deps(rig, s))).toEqual({ result: "sent", proof: "sent_folder" });
    const row = await getSend(rig.db, q.sendId);
    expect(row).toMatchObject({ status: "sent", proofSource: "sent_folder", sessionId: s.id, attemptedAtMs: rig.clock.now, sentAtMs: rig.clock.now });
    expect(row.gmailMessageId).not.toBeNull();
    expect(row.threadId).not.toBeNull();
    expect(rig.fake.sendCount()).toBe(1);
    expect(rig.fake.sentWithMessageId(q.messageId)).toHaveLength(1);
    expect(await audit(rig, "send.attempt")).toBe(1);
    expect(await audit(rig, "send.sent")).toBe(1);
    // A second call does nothing.
    expect(await processSend(rig.db, q.sendId, deps(rig, s))).toEqual({ result: "already_sent" });
    expect(rig.fake.sendCount()).toBe(1);
  });

  it("sent but Sent lags: proof none, the reconcile proves it later", async () => {
    rig = await mailRig();
    const s = await ready(rig);
    const q = await queueOne(rig);
    rig.fake.sentSearchLag = 2; // the pre-send search and the proof search both miss
    expect(await processSend(rig.db, q.sendId, deps(rig, s))).toEqual({ result: "sent", proof: "none" });
    expect((await getSend(rig.db, q.sendId)).proofSource).toBe("none");
    const rec = await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now });
    expect(rec).toEqual({ confirmed: 1, waiting: 0, needsOwner: 0 });
    expect((await getSend(rig.db, q.sendId)).proofSource).toBe("sent_folder");
    expect((await getSend(rig.db, q.sendId)).status).toBe("sent");
  });

  const cases: { name: string; fault: Parameters<MailRig["fake"]["failNext"]>[1]; status: string; outcome: unknown; paused: string | null; failure?: string }[] = [
    {
      name: "admin block: failed_not_sent and the mailbox pauses",
      fault: { status: 403, body: { error: { code: 403, errors: [{ reason: "domainPolicy" }] } } },
      status: "failed_not_sent",
      outcome: { result: "failed_not_sent", code: "MAILBOX_BLOCKED_BY_ADMIN", message: "Your Google Workspace admin blocks this app from Gmail. Ask your admin to trust it." },
      paused: "admin_blocked",
      failure: "MAILBOX_BLOCKED_BY_ADMIN",
    },
    {
      name: "bad request: failed_not_sent, never retried",
      fault: { status: 400, body: { error: { code: 400, message: "Invalid To header" } } },
      status: "failed_not_sent",
      outcome: { result: "failed_not_sent", code: "GMAIL_REFUSED", message: "Gmail refused this email. Nothing was sent." },
      paused: null,
      failure: "GMAIL_REFUSED",
    },
    {
      name: "access ended: back to queued, mailbox paused needs_sign_in",
      fault: { status: 401, body: { error: { code: 401, status: "UNAUTHENTICATED" } } },
      status: "queued",
      outcome: { result: "blocked", code: "GMAIL_NEEDS_SIGN_IN", message: "Reconnect Gmail to keep sending." },
      paused: "needs_sign_in",
    },
    {
      name: "scope missing: back to queued, mailbox paused scope_missing",
      fault: { status: 403, body: { error: { code: 403, errors: [{ reason: "insufficientPermissions" }] } } },
      status: "queued",
      outcome: { result: "blocked", code: "GMAIL_NEEDS_SIGN_IN", message: "Reconnect Gmail to keep sending." },
      paused: "scope_missing",
    },
    {
      name: "rate limited: back to queued",
      fault: { status: 429, body: { error: { code: 429, errors: [{ reason: "rateLimitExceeded" }] } } },
      status: "queued",
      outcome: { result: "blocked", code: "RATE_LIMITED", message: "Gmail asked us to slow down. Sending waits a few minutes." },
      paused: null,
    },
    { name: "server error: send_unknown, never resent", fault: { status: 503 }, status: "send_unknown", outcome: { result: "send_unknown" }, paused: null },
    { name: "lost connection: send_unknown", fault: { kind: "throw" }, status: "send_unknown", outcome: { result: "send_unknown" }, paused: null },
  ];
  for (const c of cases) {
    it(c.name, async () => {
      rig = await mailRig();
      const s = await ready(rig);
      const q = await queueOne(rig);
      rig.fake.failNext("messages.send", c.fault);
      expect(await processSend(rig.db, q.sendId, deps(rig, s))).toEqual(c.outcome);
      const row = await getSend(rig.db, q.sendId);
      expect(row.status).toBe(c.status);
      expect(row.failureReason).toBe(c.failure ?? null);
      expect((await getMailbox(rig.db, rig.mailboxId))?.pausedReason ?? null).toBe(c.paused);
      expect(rig.fake.callCount("messages.send")).toBe(1);
      expect(await audit(rig, c.status === "queued" ? "send.returned" : c.status === "send_unknown" ? "send.unknown" : "send.failed")).toBe(1);
    });
  }

  it("the token runs out between the gate and the call: back to queued, Keep sending", async () => {
    rig = await mailRig();
    const s = await ready(rig);
    const q = await queueOne(rig);
    const fresh = rig.token;
    // Expire the adapter's token after the pre-send checks (the reply check and Sent search).
    let lists = 0;
    rig.fake.failNext("messages.list", { status: 200, body: { messages: [] } });
    const orig = rig.gmail.sendRaw.bind(rig.gmail);
    rig.gmail.sendRaw = async (raw, threadId) => {
      lists++;
      rig!.token = { ...fresh, expiresAtMs: rig!.clock.now - 1 };
      return orig(raw, threadId);
    };
    expect(await processSend(rig.db, q.sendId, deps(rig, s, { token: fresh }))).toEqual({ result: "waiting", code: "KEEP_SENDING", message: "Click Keep sending" });
    expect(lists).toBe(1);
    expect((await getSend(rig.db, q.sendId)).status).toBe("queued");
    expect(rig.fake.sendCount()).toBe(0);
  });
});

describe("reapStaleSending (JOB-08)", () => {
  it("reaps rows from another session or past 10 minutes, keeps this session's fresh row", async () => {
    rig = await mailRig();
    const now = rig.clock.now;
    const mk = async (key: string, session: string | null, attemptedAgoMs: number | null) => {
      const q = await queueOne(rig!, key);
      await setStatus(
        rig!,
        q.sendId,
        "update sends set status = 'sending', session_id = $2, attempted_at = case when $3::double precision is null then null else to_timestamp($3::double precision / 1000) end where id = $1",
        [session, attemptedAgoMs === null ? null : now - attemptedAgoMs],
      );
      return q.sendId;
    };
    const other = await mk("a", "ss_old", MIN);
    const mineFresh = await mk("b", "ss_now", MIN);
    const mineStale = await mk("c", "ss_now", SENDING_STALE_MS);
    const mineEdge = await mk("d", "ss_now", SENDING_STALE_MS - 1);
    const noAttempt = await mk("e", "ss_now", null);
    expect(SENDING_STALE_MS).toBe(10 * MIN);
    expect(await reapStaleSending(rig.db, { currentSessionId: "ss_now", nowMs: now })).toBe(3);
    expect((await getSend(rig.db, other)).status).toBe("send_unknown");
    expect((await getSend(rig.db, mineFresh)).status).toBe("sending");
    expect((await getSend(rig.db, mineStale)).status).toBe("send_unknown");
    expect((await getSend(rig.db, mineEdge)).status).toBe("sending");
    expect((await getSend(rig.db, noAttempt)).status).toBe("send_unknown");
    expect(await audit(rig, "send.reaped")).toBe(3);
    expect(await reapStaleSending(rig.db, { currentSessionId: "ss_now", nowMs: now })).toBe(0);
  });

  it("with no current session, any session's row is reaped; a session-less fresh row waits out the 10 minutes", async () => {
    rig = await mailRig();
    const a = await queueOne(rig, "a");
    await setStatus(rig, a.sendId, "update sends set status = 'sending', session_id = 'ss_old', attempted_at = to_timestamp($2::double precision / 1000) where id = $1", [rig.clock.now]);
    const b = await queueOne(rig, "b");
    await setStatus(rig, b.sendId, "update sends set status = 'sending', session_id = null, attempted_at = to_timestamp($2::double precision / 1000) where id = $1", [rig.clock.now]);
    expect(await reapStaleSending(rig.db, { currentSessionId: null, nowMs: rig.clock.now })).toBe(1);
    expect((await getSend(rig.db, a.sendId)).status).toBe("send_unknown");
    expect((await getSend(rig.db, b.sendId)).status).toBe("sending");
    expect(await reapStaleSending(rig.db, { currentSessionId: null, nowMs: rig.clock.now + SENDING_STALE_MS })).toBe(1);
    expect((await getSend(rig.db, b.sendId)).status).toBe("send_unknown");
  });
});

async function unknownRow(r: MailRig, key: string, attemptedAtMs: number): Promise<{ sendId: string; messageId: string }> {
  const q = await queueOne(r, key);
  await setStatus(r, q.sendId, "update sends set status = 'sending', attempted_at = to_timestamp($2::double precision / 1000) where id = $1", [attemptedAtMs]);
  await setStatus(r, q.sendId, "update sends set status = 'send_unknown' where id = $1");
  return q;
}

describe("reconcileSends (EM-70)", () => {
  it("keeps searching for 10 minutes, then asks the Owner", async () => {
    rig = await mailRig();
    expect(RECONCILE_WINDOW_MS).toBe(10 * MIN);
    const q = await unknownRow(rig, "k", rig.clock.now);
    expect(await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now + RECONCILE_WINDOW_MS - 1 })).toEqual({ confirmed: 0, waiting: 1, needsOwner: 0 });
    let row = await getSend(rig.db, q.sendId);
    expect(row.reconcileAttempts).toBe(1);
    expect(row.needsOwner).toBe(false);
    expect(await unconfirmedSends(rig.db)).toEqual([]);
    expect(await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now + RECONCILE_WINDOW_MS })).toEqual({ confirmed: 0, waiting: 0, needsOwner: 1 });
    row = await getSend(rig.db, q.sendId);
    expect(row.reconcileAttempts).toBe(2);
    expect(row.needsOwner).toBe(true);
    expect(row.status).toBe("send_unknown");
    expect((await unconfirmedSends(rig.db)).map((x) => x.id)).toEqual([q.sendId]);
    // Rows waiting for the Owner are no longer searched.
    expect(await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now + RECONCILE_WINDOW_MS + MIN })).toEqual({ confirmed: 0, waiting: 0, needsOwner: 0 });
    expect(rig.fake.sendCount()).toBe(0);
  });

  it("finds it in Sent: sent with sent_folder proof", async () => {
    rig = await mailRig();
    const q = await unknownRow(rig, "k", rig.clock.now);
    const { buildRawMessage } = await import("@/lib/mail/mime");
    rig.fake.putSent(buildRawMessage({ from: "founder@example.com", to: TEST_RECIPIENT, subject: "Hello", text: "Hi", messageId: q.messageId, gtmId: q.sendId, dateMs: rig.clock.now }));
    expect(await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now + MIN })).toEqual({ confirmed: 1, waiting: 0, needsOwner: 0 });
    const row = await getSend(rig.db, q.sendId);
    expect(row).toMatchObject({ status: "sent", proofSource: "sent_folder", needsOwner: false, sentAtMs: rig.clock.now + MIN });
    expect(row.gmailMessageId).not.toBeNull();
    expect(await audit(rig, "send.confirmed")).toBe(1);
  });

  it("a transient error skips that row and goes on; access ended pauses and stops", async () => {
    rig = await mailRig();
    await unknownRow(rig, "a", rig.clock.now);
    await unknownRow(rig, "b", rig.clock.now);
    rig.fake.failNext("messages.list", { status: 503 });
    expect(await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now + MIN })).toEqual({ confirmed: 0, waiting: 2, needsOwner: 0 });
    rig.fake.revoke();
    expect(await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now + MIN })).toEqual({ confirmed: 0, waiting: 1, needsOwner: 0 });
    expect((await getMailbox(rig.db, rig.mailboxId))?.pausedReason).toBe("needs_sign_in");
  });

  it("an expired token or rate limit stops the pass without pausing", async () => {
    rig = await mailRig();
    await unknownRow(rig, "a", rig.clock.now);
    await unknownRow(rig, "b", rig.clock.now);
    rig.fake.failNext("messages.list", { status: 429 });
    expect(await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now + MIN })).toEqual({ confirmed: 0, waiting: 1, needsOwner: 0 });
    rig.token = { ...rig.token, expiresAtMs: rig.clock.now };
    expect(await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now + MIN })).toEqual({ confirmed: 0, waiting: 1, needsOwner: 0 });
    expect((await getMailbox(rig.db, rig.mailboxId))?.pausedReason).toBeNull();
  });

  it("a row with no attempt time is overdue at once", async () => {
    rig = await mailRig();
    const q = await queueOne(rig);
    await setStatus(rig, q.sendId, "update sends set status = 'sending', attempted_at = null where id = $1");
    await setStatus(rig, q.sendId, "update sends set status = 'send_unknown' where id = $1");
    expect(await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now })).toEqual({ confirmed: 0, waiting: 0, needsOwner: 1 });
  });

  it("orders the Owner's cards oldest first", async () => {
    rig = await mailRig();
    const late = await unknownRow(rig, "late", rig.clock.now - MIN);
    const early = await unknownRow(rig, "early", rig.clock.now - 5 * MIN);
    await reconcileSends(rig.db, rig.gmail, { nowMs: rig.clock.now + RECONCILE_WINDOW_MS });
    expect((await unconfirmedSends(rig.db)).map((x) => x.id)).toEqual([early.sendId, late.sendId]);
  });
});

describe("decideUnknown (SEND.unknown.decide)", () => {
  async function waiting(r: MailRig) {
    const q = await unknownRow(r, "k", r.clock.now - 20 * MIN);
    await reconcileSends(r.db, r.gmail, { nowMs: r.clock.now });
    return q;
  }

  it("It was sent: owner_confirmed, audited", async () => {
    rig = await mailRig();
    const q = await waiting(rig);
    const r = await decideUnknown(rig.db, rig.ctx, { sendId: q.sendId, choice: "sent" }, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r).toMatchObject({ ok: true, data: { status: "sent", closedBy: "owner" } });
    const row = await getSend(rig.db, q.sendId);
    expect(row).toMatchObject({ status: "sent", proofSource: "owner_confirmed", needsOwner: false, sentAtMs: rig.clock.now });
    expect(await audit(rig, "send.unknown.decide")).toBe(1);
  });

  it("Send again: the same row and Message-ID go back to queued, counters reset", async () => {
    rig = await mailRig();
    const q = await waiting(rig);
    const r = await decideUnknown(rig.db, rig.ctx, { sendId: q.sendId, choice: "send_again" }, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r).toMatchObject({ ok: true, data: { status: "queued", closedBy: "owner" } });
    const row = await getSend(rig.db, q.sendId);
    expect(row).toMatchObject({ status: "queued", messageId: q.messageId, needsOwner: false, reconcileAttempts: 0, attemptedAtMs: null, sessionId: null });
    expect(rig.fake.sendCount()).toBe(0);
  });

  it("found in Sent meanwhile: the card closes itself whatever the choice", async () => {
    rig = await mailRig();
    const q = await waiting(rig);
    const { buildRawMessage } = await import("@/lib/mail/mime");
    rig.fake.putSent(buildRawMessage({ from: "founder@example.com", to: TEST_RECIPIENT, subject: "Hello", text: "Hi", messageId: q.messageId, gtmId: q.sendId, dateMs: rig.clock.now }));
    const r = await decideUnknown(rig.db, rig.ctx, { sendId: q.sendId, choice: "send_again" }, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r).toMatchObject({ ok: true, data: { status: "sent", closedBy: "sent_folder" } });
    const row = await getSend(rig.db, q.sendId);
    expect(row).toMatchObject({ status: "sent", proofSource: "sent_folder", needsOwner: false });
    expect(row.gmailMessageId).not.toBeNull();
  });

  it("Send again needs the Sent search to work first; It was sent does not", async () => {
    rig = await mailRig();
    const q = await waiting(rig);
    rig.fake.failNext("messages.list", { status: 503 });
    const r = await decideUnknown(rig.db, rig.ctx, { sendId: q.sendId, choice: "send_again" }, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r).toEqual({ ok: false, code: "invalid", message: "Couldn't check your Sent folder first. Try again in a minute." });
    expect((await getSend(rig.db, q.sendId)).status).toBe("send_unknown");
    rig.fake.failNext("messages.list", { status: 503 });
    const ok = await decideUnknown(rig.db, rig.ctx, { sendId: q.sendId, choice: "sent" }, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(ok.ok).toBe(true);
  });

  it("a row no longer waiting, or a bad choice, is refused", async () => {
    rig = await mailRig();
    const q = await queueOne(rig);
    expect(await decideUnknown(rig.db, rig.ctx, { sendId: q.sendId, choice: "sent" }, { gmail: rig.gmail, nowMs: rig.clock.now })).toEqual({
      ok: false,
      code: "invalid",
      message: "This email is no longer waiting for you.",
    });
    const w = await waiting(rig);
    const bad = await decideUnknown(rig.db, rig.ctx, { sendId: w.sendId, choice: "maybe" as "sent" }, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(bad).toMatchObject({ ok: false, message: "Choose It was sent or Send again." });
    expect((await getSend(rig.db, w.sendId)).status).toBe("send_unknown");
  });

  it("only the Owner decides", async () => {
    rig = await mailRig();
    const q = await waiting(rig);
    const r = await decideUnknown(rig.db, { ...rig.ctx, role: "member" as unknown as "owner" }, { sendId: q.sendId, choice: "sent" }, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(r.ok).toBe(false);
    expect((await getSend(rig.db, q.sendId)).status).toBe("send_unknown");
  });
});
