// BP-26 test support (tests-ahead draft): ONE mail contract suite, run against both fakes (SEC-48,
// prompt step 1: "the whole BP-03e–BP-13 mail suite parameterised over an Outlook fake with fault
// injection"). A ProviderRig hides which provider is underneath so every assertion is shared.
//
// Seams (adapt HERE, never an assertion; D140, D145):
//   Gmail   : BP-03e's tests/support/mail.ts mailRig() and its fake (deliver, sentWithMessageId);
//             the fault names below are mapped onto whatever BP-03e's fake calls them.
//   Outlook : tests/support/fake-outlook.ts + BP-26's src/lib/mail/outlook.ts
//             new OutlookAdapter({ transport, getToken, nowMs }) (the same shape as GmailAdapter).
//   Upstream functions (BP-03e / BP-11 names from tests-ahead/bp-11), after BP-26 extracts the
//   adapter interface they take the adapter as `mail` (BP-26 keeps `gmail` as an alias or renames
//   every caller; either way only this file changes):
//     queueSend(db, { ws, mailboxId, to, subject, text, sendKey }, { nowMs }) -> { sendId, messageId }
//     processSend(db, sendId, { mail, session, token, appEnv, allowlist, nowMs, zone }) -> { result }
//     reconcileSend(db, sendId, { mail, nowMs }) -> { status }   (BP-03e's Sent-folder reconcile)
//     runReplyCheck(db, mailboxId, { mail, nowMs }) -> { ok }
//     startSendSession(db, ctx, { clicked, token, lease, deviceId, nowMs, zone, mail, mailboxId })
//     captureHealth(db, mailboxId, { nowMs }) -> { status: "checking" | "healthy" | "bad" | ..., line }
// X-GTM-Id: every send carries `X-GTM-Id: <our Message-ID as fixed at creation>` (D595), so the
// Outlook proof search can find it even when Exchange rewrites Message-ID (D592).
import type { Db } from "./db";
import { FakeOutlook, OUTLOOK_TEST_TOKEN, header, type StoredMessage } from "./fake-outlook";

export type Provider = "gmail" | "outlook";
export const PROVIDERS: Provider[] = ["gmail", "outlook"];
export const OUTLOOK_FOUNDER = "founder@outlook.example";
export const ZONE = "America/Los_Angeles";
/** Monday 2026-12-07 09:00 Los Angeles. */
export const RIG_T0 = Date.parse("2026-12-07T17:00:00.000Z");

/**
 * The rigs model a founder who keeps a fresh sign-in (renewal is BP-03e's own flow, tested there):
 * suites that jump a week ahead (EM-73) need a token that is still valid then (D597).
 */
const TOKEN_LIFE_MS = 30 * 24 * 3600_000;

export type MailFault = "accept_then_drop" | "policy_403" | "revoked" | "throttle" | "down" | "checkpoint_expired";

export interface SentMail {
  to: string[];
  subject: string;
  gtmId: string | undefined;
  /** The provider's handle for the thread (Gmail threadId / Graph conversationId). */
  ref: unknown;
}

export interface ProviderRig {
  provider: Provider;
  db: Db;
  ws: string;
  ctx: { role: "owner"; ws: string; actorId: null };
  mailboxId: string;
  founder: string;
  /** A recipient the staging/dev allowlist accepts (BR-6). */
  recipient: string;
  clock: { now: number };
  // world
  sent(): SentMail[];
  sendCalls(): number;
  fault(f: MailFault): void;
  clear(): void;
  lagSentSearch(n: number): void;
  putInSent(o: { to: string; subject: string; messageId: string }): void;
  deliverReply(o: { from: string; body: string; subject?: string; folder: "inbox" | "junk"; to?: SentMail }): void;
  // app
  session(): Promise<unknown>;
  queue(o: { to?: string; subject?: string; text?: string; sendKey: string }): Promise<{ sendId: string; messageId: string }>;
  process(sendId: string, over?: { appEnv?: string; session?: unknown }): Promise<{ result: string }>;
  reconcile(sendId: string): Promise<{ status: string }>;
  check(): Promise<{ ok: boolean }>;
  health(): Promise<{ status: string; line: string }>;
  sendRow(sendId: string): Promise<{ status: string; proof_source: string | null; provider_message_id: string | null; provider_thread_id: string | null }>;
  close(): Promise<void>;
}

async function upstream() {
  const [outbox, session, check, capture] = await Promise.all([
    import("../../src/lib/send/outbox"),
    import("../../src/lib/send/session"),
    import("../../src/lib/mail/reply-check"),
    import("../../src/lib/mail/capture"),
  ]);
  return { outbox, session, check, capture };
}

function common(base: {
  provider: Provider;
  db: Db;
  ws: string;
  mailboxId: string;
  founder: string;
  recipient: string;
  allowlist: string[];
  clock: { now: number };
  mail: unknown;
  token: unknown;
}) {
  const ctx = { role: "owner" as const, ws: base.ws, actorId: null };
  let current: unknown = null;
  const rig = {
    ...base,
    ctx,
    async session() {
      const { session } = await upstream();
      const s = await session.startSendSession(base.db, ctx, {
        clicked: true,
        token: base.token,
        lease: { deviceId: "laptop", deviceName: "laptop", heartbeatAtMs: base.clock.now },
        deviceId: "laptop",
        nowMs: base.clock.now,
        zone: ZONE,
        mail: base.mail,
        gmail: base.mail,
        mailboxId: base.mailboxId,
      } as never);
      // A refused start (paused or disconnected mailbox) leaves no session; processSend then
      // refuses the send, which is what the assertions check.
      current = s.ok ? s.session : null;
      return current;
    },
    async queue(o: { to?: string; subject?: string; text?: string; sendKey: string }) {
      const { outbox } = await upstream();
      return outbox.queueSend(base.db, { ws: base.ws, mailboxId: base.mailboxId, to: o.to ?? base.recipient, subject: o.subject ?? "Support onboarding", text: o.text ?? "Hi Dana,\n\nOne question.\n\nAvery", sendKey: o.sendKey }, { nowMs: base.clock.now });
    },
    async process(sendId: string, over: { appEnv?: string; session?: unknown } = {}) {
      const { outbox } = await upstream();
      if (!current && over.session === undefined) await rig.session();
      // BP-03e names the "found in Sent before sending, no send call" outcome already_sent; the
      // suite's provider-neutral word for it is sent (the row is sent, proof sent_folder; D597).
      const out = await outbox.processSend(base.db, sendId, {
        mail: base.mail,
        gmail: base.mail,
        session: over.session ?? current,
        token: base.token,
        appEnv: over.appEnv ?? "development",
        allowlist: base.allowlist,
        nowMs: base.clock.now,
        zone: ZONE,
      } as never);
      return out.result === "already_sent" ? { ...out, result: "sent" } : out;
    },
    async reconcile(sendId: string) {
      const { outbox } = await upstream();
      return outbox.reconcileSend(base.db, sendId, { mail: base.mail, gmail: base.mail, nowMs: base.clock.now } as never);
    },
    async check() {
      const { check } = await upstream();
      return check.runReplyCheck(base.db, base.mailboxId, { mail: base.mail, gmail: base.mail, nowMs: base.clock.now } as never);
    },
    async health() {
      const { capture } = await upstream();
      const v = await capture.getCaptureView(base.db, base.mailboxId, { nowMs: base.clock.now });
      return { status: v.state, line: v.words };
    },
    async sendRow(sendId: string) {
      const r = await base.db.query<{ status: string; proof_source: string | null; provider_message_id: string | null; provider_thread_id: string | null }>(
        "select status, proof_source, provider_message_id, provider_thread_id from sends where id = $1",
        [sendId],
      );
      return r.rows[0];
    },
    async close() {
      await base.db.close();
    },
  };
  return rig;
}

/** The Outlook rig: the founder's Outlook mailbox connected (mail_provider outlook), no check run yet. */
export async function outlookRig(): Promise<ProviderRig & { fake: FakeOutlook }> {
  const { openMemoryDb } = await import("./db");
  const { OutlookAdapter } = await import("../../src/lib/mail/outlook");
  const db = await openMemoryDb();
  const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
  const clock = { now: RIG_T0 };
  const fake = new FakeOutlook({ address: OUTLOOK_FOUNDER, nowMs: () => clock.now });
  const token = { accessToken: OUTLOOK_TEST_TOKEN, scopes: ["Mail.Send", "Mail.Read"], email: OUTLOOK_FOUNDER, expiresAtMs: RIG_T0 + TOKEN_LIFE_MS };
  const mail = new OutlookAdapter({
    transport: (req: { method: string; url: string; headers?: Record<string, string>; body?: unknown }) => fake.transport(req),
    getToken: () => token,
    nowMs: () => clock.now,
  });
  const mailboxId = (
    await db.query<{ id: string }>("insert into mailboxes (address, mail_provider, capture_status, daily_cap, clean_days) values ($1, 'outlook', 'checking', 25, 9) returning id", [OUTLOOK_FOUNDER])
  ).rows[0].id;
  const recipient = "alicia.test+prospect@example.com";
  const base = common({ provider: "outlook", db, ws, mailboxId, founder: OUTLOOK_FOUNDER, recipient, allowlist: [recipient], clock, mail, token });
  const toSent = (m: StoredMessage): SentMail => ({ to: m.to, subject: m.subject, gtmId: header(m, "X-GTM-Id"), ref: m });
  return {
    ...base,
    fake,
    sent: () => fake.sent().map(toSent),
    sendCalls: () => fake.sendMailCalls(),
    fault: (f) => fake.fault(f === "checkpoint_expired" ? "delta_expired" : f),
    clear: () => fake.clear(),
    lagSentSearch: (n) => fake.lagSentSearch(n),
    putInSent: (o) => {
      fake.putInSent({ to: o.to, subject: o.subject, gtmId: o.messageId });
    },
    deliverReply: (o) => {
      fake.deliver({ from: o.from, subject: o.subject ?? "Re: Support onboarding", body: o.body, folder: o.folder === "junk" ? "junkemail" : "inbox", replyTo: o.to?.ref as StoredMessage | undefined });
    },
  };
}

/**
 * The Gmail rig: BP-03e's mailRig over its fake Gmail (src/fakes/gmail.ts). The fault names map
 * onto that fake's own API (failNext / revoke / expireHistory / sentSearchLag / putSent).
 */
async function gmailRig(): Promise<ProviderRig> {
  const m = await import("./mail");
  const r = await m.mailRig();
  r.token = { ...r.token, expiresAtMs: r.clock.now + TOKEN_LIFE_MS };
  const fake = r.fake;
  const base = common({ provider: "gmail", db: r.db, ws: r.ws, mailboxId: r.mailboxId, founder: m.FOUNDER, recipient: m.TEST_RECIPIENT, allowlist: m.ALLOWLIST, clock: r.clock, mail: r.gmail, token: r.token });
  const READS = ["messages.list", "history.list", "messages.get"] as const;
  const b64url = (t: string) => Buffer.from(t, "utf8").toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return {
    ...base,
    sent: () =>
      fake.messages
        .filter((x) => x.labelIds.includes("SENT"))
        .map((x) => ({ to: (x.headers.to ?? "").split(",").map((a) => a.trim()), subject: x.headers.subject ?? "", gtmId: x.headers["x-gtm-id"], ref: x })),
    sendCalls: () => fake.callCount("messages.send"),
    fault: (f) => {
      switch (f) {
        case "accept_then_drop":
          return fake.failNext("messages.send", { kind: "accept_then_throw" });
        case "policy_403":
          return fake.failNext("messages.send", { status: 403, body: { error: { code: 403, message: "Message rejected by your organization's sending policy.", errors: [{ reason: "forbidden" }] } } });
        case "revoked":
          return fake.revoke();
        case "throttle":
          for (const op of READS) fake.failNext(op, { status: 429, body: { error: { code: 429, message: "Too many requests", errors: [{ reason: "rateLimitExceeded" }] } } }, 20);
          return;
        case "down":
          for (const op of READS) fake.failNext(op, { status: 503 }, 20);
          return;
        case "checkpoint_expired":
          return fake.expireHistory();
      }
    },
    clear: () => (fake as unknown as { faults: Map<string, unknown> }).faults.clear(),
    lagSentSearch: (n) => {
      fake.sentSearchLag = n;
    },
    putInSent: (o) => {
      fake.putSent(b64url(`From: ${m.FOUNDER}\r\nTo: ${o.to}\r\nSubject: ${o.subject}\r\nMessage-ID: ${o.messageId}\r\nX-GTM-Id: ${o.messageId}\r\n\r\nHi\r\n`));
    },
    deliverReply: (o) => {
      fake.deliver({
        from: o.from,
        subject: o.subject ?? "Re: Support onboarding",
        body: o.body,
        folder: o.folder === "junk" ? "SPAM" : "INBOX",
        inReplyTo: o.to?.gtmId,
      });
    },
  };
}

export async function providerRig(p: Provider): Promise<ProviderRig> {
  return p === "outlook" ? outlookRig() : gmailRig();
}
