/**
 * The send outbox (GC-B6, DATA_MODEL §3c `sends`, ARCHITECTURE_V2_INTEGRITY §1 item 5 and §6).
 * An email is sent AT MOST ONCE:
 *  1. the outbox row comes first, with our own Message-ID fixed at creation;
 *  2. before the one Gmail call: the recipient guard outside production (BR-6), that day's send
 *     session (Start/Keep sending), a fresh reply check (GC-C1/GC-J1) and a Sent-folder search
 *     for our Message-ID — if it is already there (another device, an earlier attempt), the row
 *     is marked sent and Gmail gets no send call (DB-114);
 *  3. exactly one messages.send; an unclear answer (timeout, 5xx, lost connection, closed tab)
 *     becomes send_unknown, which is NEVER resent automatically. It is resolved by finding the
 *     Message-ID in Sent (retried for 10 minutes, EM-70), otherwise by the Owner's decision on the
 *     "Couldn't confirm this sent" card (D107, D109);
 *  4. a definite refusal is failed_not_sent with its reason (EM-06), never retried; an auth or
 *     rate refusal means Gmail did not take it, so the row goes back to queued and waits.
 * canSend's other checks (caps, suppression, approval) arrive with BP-12a and run before step 2.
 *
 * Provider-neutral (BP-26, SEC-48): the worker talks to the founder's mailbox only through the
 * mail adapter interface (Gmail or Outlook). Every email carries `X-GTM-Id: <our Message-ID>`
 * (D595), so the Sent-folder proof works even when the provider rewrites Message-ID (D592).
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import type { GoogleToken } from "@/lib/auth/token";
import type { AppEnv } from "@/lib/env";
import { assertAllowedRecipient, RecipientNotAllowedError } from "@/lib/send-guard";
import type { MailAdapter, MailErrorCode } from "@/lib/mail/adapter";
import { buildRawMessage, newMessageId, MailHeaderError } from "@/lib/mail/mime";
import { getMailbox, pauseMailbox } from "@/lib/mail/mailbox";
import { captureHealth, replyGate, type ReplyGateCode } from "@/lib/mail/capture";
import { runReplyCheck, type CapturedReply } from "@/lib/mail/reply-check";
import { sessionAllows, type SendSession } from "./session";

export type SendStatus = "queued" | "sending" | "sent" | "failed_not_sent" | "send_unknown" | "cancelled";
export type ProofSource = "sent_folder" | "bcc_copy" | "owner_confirmed" | "none";

/** How long the reconcile keeps searching Sent before the Owner decides (EM-70). */
export const RECONCILE_WINDOW_MS = 10 * 60_000;
/** A row left in sending this long (or by an earlier session) is reaped to send_unknown (JOB-08). */
export const SENDING_STALE_MS = 10 * 60_000;

export interface SendRow {
  id: string;
  workspaceId: string;
  mailboxId: string;
  kind: string;
  status: SendStatus;
  sendKey: string;
  messageId: string;
  /** The provider's id for the sent message (Gmail id / Graph id), once known. */
  providerMessageId: string | null;
  /** The provider's thread (Gmail threadId / Graph conversationId). */
  providerThreadId: string | null;
  /** @deprecated BP-03e name; the same value as providerMessageId. */
  gmailMessageId: string | null;
  /** @deprecated BP-03e name; the same value as providerThreadId. */
  threadId: string | null;
  inReplyTo: string | null;
  recipient: string;
  sessionId: string | null;
  attemptedAtMs: number | null;
  sentAtMs: number | null;
  proofSource: ProofSource | null;
  failureReason: string | null;
  cancelReason: string | null;
  reconcileAttempts: number;
  needsOwner: boolean;
}

const toMs = (v: unknown): number | null => (v === null || v === undefined ? null : typeof v === "string" ? Date.parse(v) : (v as { getTime(): number }).getTime());
const ts = (p: string) => `to_timestamp(${p}::double precision / 1000)`;

function toRow(r: Record<string, unknown>): SendRow {
  return {
    id: String(r.id),
    workspaceId: String(r.workspace_id),
    mailboxId: String(r.mailbox_id),
    kind: String(r.kind),
    status: r.status as SendStatus,
    sendKey: String(r.send_key),
    messageId: String(r.message_id),
    providerMessageId: (r.provider_message_id as string | null) ?? null,
    providerThreadId: (r.provider_thread_id as string | null) ?? null,
    gmailMessageId: (r.provider_message_id as string | null) ?? null,
    threadId: (r.provider_thread_id as string | null) ?? null,
    inReplyTo: (r.in_reply_to as string | null) ?? null,
    recipient: String(r.recipient),
    sessionId: (r.session_id as string | null) ?? null,
    attemptedAtMs: toMs(r.attempted_at),
    sentAtMs: toMs(r.sent_at),
    proofSource: (r.proof_source as ProofSource | null) ?? null,
    failureReason: (r.failure_reason as string | null) ?? null,
    cancelReason: (r.cancel_reason as string | null) ?? null,
    reconcileAttempts: Number(r.reconcile_attempts ?? 0),
    needsOwner: Boolean(r.needs_owner),
  };
}

export async function getSend(db: Db | PgClient, id: string): Promise<SendRow> {
  const r = await db.query<Record<string, unknown>>("select * from sends where id = $1", [id]);
  if (!r.rows.length) throw new Error(`send ${id} not found`);
  return toRow(r.rows[0]);
}

function randomKey(prefix: string): string {
  const a = new Uint8Array(8);
  globalThis.crypto.getRandomValues(a);
  return `${prefix}:${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function uuid(): string {
  return globalThis.crypto.randomUUID();
}

export interface QueueSendInput {
  ws: string;
  mailboxId: string;
  to: string;
  subject: string;
  text: string;
  /** Unique per email: approval content hash + step number, or `test:` for BP-03e test sends. */
  sendKey: string;
  kind?: "first_touch" | "follow_up" | "reply";
  threadId?: string | null;
  inReplyTo?: string | null;
  /** BP-12a: the sequence step this email is (GC-C1), its person and account. */
  stepId?: string | null;
  personId?: string | null;
  accountId?: string | null;
}

/** Create the outbox row (and its content) once; the same send_key returns the same row. */
export async function queueSend(db: Db, input: QueueSendInput, o: { nowMs: number }): Promise<{ sendId: string; messageId: string; created: boolean }> {
  if (/[\r\n]/.test(input.to)) throw new MailHeaderError("to");
  if (/[\r\n]/.test(input.subject)) throw new MailHeaderError("subject");
  const existing = await db.query<{ id: string; message_id: string }>("select id, message_id from sends where workspace_id = $1 and send_key = $2", [
    input.ws,
    input.sendKey,
  ]);
  if (existing.rows.length) return { sendId: existing.rows[0].id, messageId: existing.rows[0].message_id, created: false };
  const mailbox = await getMailbox(db, input.mailboxId);
  if (!mailbox) throw new Error("queueSend: mailbox not connected");
  const id = uuid();
  const messageId = newMessageId(mailbox.address, id);
  const r = await db.writeOnce(`send.queue:${input.ws}:${input.sendKey}`, async (tx) => {
    await tx.query(
      `insert into sends (id, workspace_id, mailbox_id, kind, status, send_key, message_id, recipient, provider_thread_id, in_reply_to, created_at, step_id, person_id, account_id)
       values ($1, $2, $3, $4, 'queued', $5, $6, $7, $8, $9, ${ts("$10")}, $11, $12, $13)`,
      [
        id,
        input.ws,
        input.mailboxId,
        input.kind ?? "first_touch",
        input.sendKey,
        messageId,
        input.to.trim().toLowerCase(),
        input.threadId ?? null,
        input.inReplyTo ?? null,
        o.nowMs,
        input.stepId ?? null,
        input.personId ?? null,
        input.accountId ?? null,
      ],
    );
    await tx.query("insert into send_contents (send_id, workspace_id, subject, body_text) values ($1, $2, $3, $4)", [id, input.ws, input.subject, input.text]);
    await tx.query("select audit_append($1, 'system', null, 'send.queued', $2, '{}'::jsonb)", [input.ws, id]);
  });
  if (!r.applied) {
    const again = await db.query<{ id: string; message_id: string }>("select id, message_id from sends where workspace_id = $1 and send_key = $2", [input.ws, input.sendKey]);
    return { sendId: again.rows[0].id, messageId: again.rows[0].message_id, created: false };
  }
  return { sendId: id, messageId, created: true };
}

/**
 * Move a row between states in one transaction, only if it is still in one of `from`.
 * Returns false when another worker moved it first. Writes one system audit row.
 */
async function transition(
  db: Db,
  row: SendRow,
  from: SendStatus[],
  to: SendStatus,
  set: Record<string, unknown>,
  auditAction: string,
): Promise<boolean> {
  const cols = Object.keys(set);
  const assigns = cols.map((c, i) => (c.endsWith("_at") ? `${c} = ${ts(`$${i + 4}`)}` : `${c} = $${i + 4}`));
  const r = await db.writeOnce(randomKey(`send.${to}:${row.id}`), async (tx) => {
    const up = await tx.query<{ id: string }>(
      `update sends set status = $2${assigns.length ? ", " + assigns.join(", ") : ""} where id = $1 and status = any($3::text[]) returning id`,
      [row.id, to, from, ...cols.map((c) => set[c])],
    );
    if (!up.rows.length) return false;
    await tx.query("select audit_append($1, 'system', null, $2, $3, $4::jsonb)", [row.workspaceId, auditAction, row.id, JSON.stringify({ from: row.status, to })]);
    return true;
  });
  return r.applied && r.result === true;
}

async function setFields(db: Db, id: string, set: Record<string, unknown>): Promise<void> {
  const cols = Object.keys(set);
  const assigns = cols.map((c, i) => (c.endsWith("_at") ? `${c} = ${ts(`$${i + 2}`)}` : `${c} = $${i + 2}`));
  await db.writeOnce(randomKey(`send.fields:${id}`), async (tx) => {
    await tx.query(`update sends set ${assigns.join(", ")} where id = $1`, [id, ...cols.map((c) => set[c])]);
  });
}

/** The mail adapter a caller passed (`mail`, or BP-03e's `gmail`). */
export function mailOf(deps: { mail?: MailAdapter; gmail?: MailAdapter }): MailAdapter {
  const m = deps.mail ?? deps.gmail;
  if (!m) throw new Error("no mail adapter given");
  return m;
}

const nonEmpty = (v: string | null | undefined): string | null => (v ? v : null);

export interface WorkerDeps {
  /** The founder's mailbox (Gmail or Outlook) through the one adapter interface. */
  mail?: MailAdapter;
  /** BP-03e name for `mail`, kept for existing callers. */
  gmail?: MailAdapter;
  session: SendSession | null;
  token: GoogleToken | null;
  appEnv: AppEnv;
  /** Test recipients (tooling/test-recipients.json) allowed outside production. */
  allowlist: string[];
  nowMs: number;
  zone: string;
  notify?: (r: CapturedReply) => void;
  /**
   * BP-12a: runs right before the row is claimed for the one Gmail call (after the fresh reply
   * check and the Sent search), so a pause, kill or opt-out that landed meanwhile still stops it.
   */
  beforeSend?: () => Promise<{ ok: true } | { ok: false; message: string }>;
  /** BP-12a: told when Gmail refused the send for quota, so the mailbox or workspace pauses (EM-03, EM-17). */
  onRateLimit?: (info: RateLimitInfo) => void;
}

export type SendOutcome =
  | { result: "sent"; proof: ProofSource }
  | { result: "already_sent" }
  | { result: "cancelled"; reason: string }
  | { result: "waiting"; code: "START_SENDING" | "KEEP_SENDING" | "IN_PROGRESS"; message: string }
  | { result: "blocked"; code: ReplyGateCode | "SENT_CHECK_FAILED" | "RATE_LIMITED" | "GATE"; message: string }
  | { result: "refused"; code: "RECIPIENT_NOT_ALLOWED"; message: string }
  | { result: "failed_not_sent"; code: string; message: string }
  | { result: "send_unknown" };

const FAILURE_WORDS: Record<string, string> = {
  MAILBOX_BLOCKED_BY_ADMIN: "Your Google Workspace admin blocks this app from Gmail. Ask your admin to trust it.",
  GMAIL_REFUSED: "Gmail refused this email. Nothing was sent.",
  RECIPIENT_NOT_ALLOWED: "Outside the live site, emails go only to your own test addresses.",
};

function failureOutcome(code: string): SendOutcome {
  return { result: "failed_not_sent", code, message: FAILURE_WORDS[code] ?? "Not sent." };
}

/** Process one queued outbox row. Safe to call again at any time: it never sends twice. */
export async function processSend(db: Db, sendId: string, deps: WorkerDeps): Promise<SendOutcome> {
  const mail = mailOf(deps);
  const row = await getSend(db, sendId);
  switch (row.status) {
    case "sent":
      return { result: "already_sent" };
    case "cancelled":
      return { result: "cancelled", reason: row.cancelReason ?? "cancelled" };
    case "failed_not_sent":
      return failureOutcome(row.failureReason ?? "GMAIL_REFUSED");
    case "send_unknown":
      return { result: "send_unknown" };
    case "sending":
      return { result: "waiting", code: "IN_PROGRESS", message: "Sending now" };
    default:
      break;
  }

  // BR-6 / JOB-11: outside production only the founder's test addresses, before ANY Gmail call.
  try {
    assertAllowedRecipient({ appEnv: deps.appEnv, to: row.recipient, allowlist: deps.allowlist });
  } catch (e) {
    if (!(e instanceof RecipientNotAllowedError)) throw e;
    await transition(db, row, ["queued"], "failed_not_sent", { failure_reason: "RECIPIENT_NOT_ALLOWED" }, "send.refused");
    return { result: "refused", code: "RECIPIENT_NOT_ALLOWED", message: FAILURE_WORDS.RECIPIENT_NOT_ALLOWED };
  }

  // Nothing sends without that day's click and a token that is not about to expire (UI-97).
  const gate = sessionAllows(deps.session, deps.token, { nowMs: deps.nowMs, zone: deps.zone });
  if (!gate.ok) return { result: "waiting", code: gate.code, message: gate.message };

  const mailbox = await getMailbox(db, row.mailboxId);
  const pre = replyGate(captureHealth(mailbox, deps.nowMs));
  if (!pre.ok && pre.code !== "REPLY_CAPTURE_UNHEALTHY") return { result: "blocked", code: pre.code, message: pre.message };

  // GC-C1 / EM-69: a fresh reply check immediately before the send.
  const check = await runReplyCheck(db, row.mailboxId, { mail, nowMs: deps.nowMs, notify: deps.notify });
  const afterCheck = await getSend(db, sendId);
  if (afterCheck.status === "cancelled") return { result: "cancelled", reason: afterCheck.cancelReason ?? "reply" };
  if (afterCheck.status !== "queued") return processSend(db, sendId, deps);
  const view = captureHealth(await getMailbox(db, row.mailboxId), deps.nowMs);
  const gateNow = replyGate(view);
  if (!check.ok || !gateNow.ok) {
    if (!gateNow.ok && gateNow.code !== "REPLY_CAPTURE_UNHEALTHY") return { result: "blocked", code: gateNow.code, message: gateNow.message };
    return { result: "blocked", code: "REPLY_CAPTURE_UNHEALTHY", message: "Replies not checked" };
  }

  // DB-114 / ARCHITECTURE §1 item 5: already in Sent? Then it was sent; never send it again.
  const inSent = await mail.findSentByMessageId(row.messageId);
  if (!inSent.ok) return { result: "blocked", code: "SENT_CHECK_FAILED", message: "Couldn't check your Sent folder first. We'll try again." };
  if (inSent.data) {
    await transition(
      db,
      afterCheck,
      ["queued"],
      "sent",
      { proof_source: "sent_folder", provider_message_id: nonEmpty(inSent.data.id), provider_thread_id: nonEmpty(inSent.data.threadId), sent_at: deps.nowMs, needs_owner: false },
      "send.found_in_sent",
    );
    return { result: "already_sent" };
  }

  const content = await db.query<{ subject: string; body_text: string }>("select subject, body_text from send_contents where send_id = $1", [sendId]);
  if (!content.rows.length || !mailbox) return failureOutcome("GMAIL_REFUSED");

  if (deps.beforeSend) {
    const last = await deps.beforeSend();
    if (!last.ok) return { result: "blocked", code: "GATE", message: last.message };
  }

  const claimed = await transition(
    db,
    afterCheck,
    ["queued"],
    "sending",
    { attempted_at: deps.nowMs, session_id: deps.session?.id ?? null },
    "send.attempt",
  );
  if (!claimed) return { result: "waiting", code: "IN_PROGRESS", message: "Sending now" };
  const sending: SendRow = { ...afterCheck, status: "sending" };

  // GC-A8 (BP-11): From is the verified sending address the inbox step saved (the signed-in
  // Gmail or an accepted alias); until one is saved, the signed-in address itself.
  const fromRow = await db.query<{ f: string | null }>("select from_address as f from mailboxes where id = $1", [mailbox.id]);
  const fromAddress = fromRow.rows[0]?.f?.trim() || mailbox.address;

  let raw: string;
  try {
    raw = buildRawMessage({
      from: fromAddress,
      to: row.recipient,
      subject: content.rows[0].subject,
      text: content.rows[0].body_text,
      messageId: row.messageId,
      gtmId: row.messageId,
      dateMs: deps.nowMs,
      inReplyTo: row.inReplyTo,
    });
  } catch (e) {
    if (!(e instanceof MailHeaderError)) throw e;
    await transition(db, sending, ["sending"], "failed_not_sent", { failure_reason: "GMAIL_REFUSED" }, "send.failed");
    return failureOutcome("GMAIL_REFUSED");
  }

  // The ONE provider send call for this row. Never retried here.
  const res = await mail.sendRaw(raw, row.providerThreadId);
  if (res.ok) {
    await transition(
      db,
      sending,
      ["sending"],
      "sent",
      { provider_message_id: nonEmpty(res.data.id), provider_thread_id: nonEmpty(res.data.threadId) ?? row.providerThreadId, sent_at: deps.nowMs, proof_source: "none" },
      "send.sent",
    );
    // EM-62: prove it by finding our Message-ID in Sent; the reconcile retries if it lags.
    const proof = await mail.findSentByMessageId(row.messageId);
    if (proof.ok && proof.data) {
      await setFields(db, row.id, proofFields(proof.data));
      return { result: "sent", proof: "sent_folder" };
    }
    return { result: "sent", proof: "none" };
  }
  return handleSendError(db, sending, res, deps.onRateLimit);
}

/** Proof found in Sent: the source, and the provider's ids when the send call gave none (Outlook). */
function proofFields(found: { id: string; threadId: string }): Record<string, unknown> {
  const set: Record<string, unknown> = { proof_source: "sent_folder" };
  if (found.id) set.provider_message_id = found.id;
  if (found.threadId) set.provider_thread_id = found.threadId;
  return set;
}

/** Gmail's quota answer for a refused send: its HTTP status, retry time and reason words. */
export interface RateLimitInfo {
  status?: number;
  retryAfterMs?: number;
  detail?: string;
}

async function handleSendError(
  db: Db,
  row: SendRow,
  err: { code: MailErrorCode; status?: number; retryAfterMs?: number; detail?: string },
  onRateLimit?: (info: RateLimitInfo) => void,
): Promise<SendOutcome> {
  const code = err.code;
  switch (code) {
    case "admin_blocked":
      await transition(db, row, ["sending"], "failed_not_sent", { failure_reason: "MAILBOX_BLOCKED_BY_ADMIN" }, "send.failed");
      await pauseMailbox(db, row.mailboxId, "admin_blocked");
      return failureOutcome("MAILBOX_BLOCKED_BY_ADMIN");
    case "bad_request":
      await transition(db, row, ["sending"], "failed_not_sent", { failure_reason: "GMAIL_REFUSED" }, "send.failed");
      return failureOutcome("GMAIL_REFUSED");
    case "needs_sign_in":
    case "scope_missing":
      // Gmail rejected the credentials before taking the message: definitely not sent.
      await transition(db, row, ["sending"], "queued", {}, "send.returned");
      await pauseMailbox(db, row.mailboxId, code === "needs_sign_in" ? "needs_sign_in" : "scope_missing");
      return { result: "blocked", code: "GMAIL_NEEDS_SIGN_IN", message: "Reconnect Gmail to keep sending." };
    case "token_expired":
      await transition(db, row, ["sending"], "queued", {}, "send.returned");
      return { result: "waiting", code: "KEEP_SENDING", message: "Click Keep sending" };
    case "rate_limited":
      await transition(db, row, ["sending"], "queued", {}, "send.returned");
      onRateLimit?.({ status: err.status, retryAfterMs: err.retryAfterMs, detail: err.detail });
      return { result: "blocked", code: "RATE_LIMITED", message: "Gmail asked us to slow down. Sending waits a few minutes." };
    default:
      // network, 5xx, not_found: Gmail may have taken it. Never resend automatically (GC-B6, EM-01).
      await transition(db, row, ["sending"], "send_unknown", {}, "send.unknown");
      return { result: "send_unknown" };
  }
}

/**
 * JOB-08 (browser): a row left in sending by an earlier session (closed tab, crash, sleep), or
 * in sending for 10+ minutes, becomes send_unknown at once and is reconciled, never resent.
 */
export async function reapStaleSending(db: Db, o: { currentSessionId: string | null; nowMs: number }): Promise<number> {
  const r = await db.writeOnce(randomKey("send.reap"), async (tx) => {
    const up = await tx.query<{ id: string; workspace_id: string }>(
      `update sends set status = 'send_unknown'
        where status = 'sending'
          and (session_id is distinct from $1 or attempted_at is null or attempted_at <= ${ts("$2")})
        returning id, workspace_id`,
      [o.currentSessionId, o.nowMs - SENDING_STALE_MS],
    );
    for (const x of up.rows) {
      await tx.query("select audit_append($1, 'system', null, 'send.reaped', $2, '{}'::jsonb)", [x.workspace_id, x.id]);
    }
    return up.rows.length;
  });
  return r.result ?? 0;
}

/**
 * Proof of send by Message-ID in Sent (GC-B6, EM-62, EM-70). send_unknown rows found in Sent
 * become sent (sent_folder); rows Gmail accepted get their proof. Not found after 10 minutes:
 * the row waits for the Owner ("Couldn't confirm this sent"). Never sends anything.
 */
export async function reconcileSends(db: Db, mail: MailAdapter, o: { nowMs: number }): Promise<{ confirmed: number; waiting: number; needsOwner: number }> {
  const rows = await db.query<Record<string, unknown>>(
    `select * from sends where (status = 'send_unknown' and not needs_owner) or (status = 'sent' and proof_source = 'none')
      order by attempted_at nulls first limit 50`,
  );
  let confirmed = 0;
  let waiting = 0;
  let needsOwner = 0;
  for (const raw of rows.rows) {
    const r = await reconcileRow(db, mail, toRow(raw), o.nowMs);
    if (r === "confirmed") confirmed++;
    else if (r === "needs_owner") needsOwner++;
    else {
      waiting++;
      if (r === "stop") break;
    }
  }
  return { confirmed, waiting, needsOwner };
}

/** One row of the reconcile: confirmed from Sent, still waiting, waiting for the Owner, or stop (auth / rate). */
async function reconcileRow(db: Db, mail: MailAdapter, row: SendRow, nowMs: number): Promise<"confirmed" | "waiting" | "needs_owner" | "stop"> {
  const found = await mail.findSentByMessageId(row.messageId);
  if (!found.ok) {
    if (found.code === "needs_sign_in") await pauseMailbox(db, row.mailboxId, "needs_sign_in");
    return found.code === "needs_sign_in" || found.code === "token_expired" || found.code === "rate_limited" ? "stop" : "waiting";
  }
  if (found.data) {
    if (row.status === "send_unknown") {
      await transition(
        db,
        row,
        ["send_unknown"],
        "sent",
        { ...proofFields(found.data), sent_at: nowMs, needs_owner: false },
        "send.confirmed",
      );
    } else {
      await setFields(db, row.id, proofFields(found.data));
    }
    return "confirmed";
  }
  const since = row.attemptedAtMs ?? 0;
  const overdue = nowMs - since >= RECONCILE_WINDOW_MS;
  if (row.status === "send_unknown" && overdue) {
    await setFields(db, row.id, { reconcile_attempts: row.reconcileAttempts + 1, last_reconcile_at: nowMs, needs_owner: true });
    return "needs_owner";
  }
  await setFields(db, row.id, { reconcile_attempts: row.reconcileAttempts + 1, last_reconcile_at: nowMs });
  return "waiting";
}

/**
 * Reconcile ONE send (BP-26 mail suite): a send_unknown row, or a sent row still without proof,
 * is looked for in Sent; any other row is left as it is. Never sends anything.
 */
export async function reconcileSend(db: Db, sendId: string, deps: { mail?: MailAdapter; gmail?: MailAdapter; nowMs: number }): Promise<{ status: SendStatus }> {
  const row = await getSend(db, sendId);
  const open = (row.status === "send_unknown" && !row.needsOwner) || (row.status === "sent" && row.proofSource === "none");
  if (open) await reconcileRow(db, mailOf(deps), row, deps.nowMs);
  return { status: (await getSend(db, sendId)).status };
}

/** Sends waiting for the Owner's "Couldn't confirm this sent" decision. */
export async function unconfirmedSends(db: Db): Promise<SendRow[]> {
  const r = await db.query<Record<string, unknown>>("select * from sends where status = 'send_unknown' and needs_owner order by attempted_at");
  return r.rows.map(toRow);
}

/**
 * SEND.unknown.decide: "It was sent" (proof owner_confirmed) or "Send again" (the same row and
 * Message-ID go back to queued; the worker searches Sent again before any send, and BP-12a's
 * canSend re-runs). If the message turned up in Sent meanwhile, the card closes itself.
 */
export async function decideUnknown(
  db: Db,
  ctx: ActionContext,
  input: { sendId: string; choice: "sent" | "send_again" },
  deps: { mail?: MailAdapter; gmail?: MailAdapter; nowMs: number },
): Promise<ActionResult<{ status: SendStatus; closedBy: "sent_folder" | "owner" }>> {
  const row = await getSend(db, input.sendId);
  if (row.status !== "send_unknown") {
    return { ok: false, code: "invalid", message: "This email is no longer waiting for you." };
  }
  const found = await mailOf(deps).findSentByMessageId(row.messageId);
  if (!found.ok && input.choice === "send_again") {
    return { ok: false, code: "invalid", message: "Couldn't check your Sent folder first. Try again in a minute." };
  }
  const inSent = found.ok ? found.data : null;
  return runAction(db, ctx, {
    name: "send.unknown.decide",
    idempotencyId: randomKey(`send.unknown.decide:${row.id}`),
    input,
    subject: row.id,
    validate: (i) => (["sent", "send_again"].includes((i as { choice: string }).choice) ? true : "Choose It was sent or Send again."),
    run: async (tx) => {
      if (inSent) {
        await tx.query(
          `update sends set status = 'sent', proof_source = 'sent_folder', provider_message_id = coalesce($2, provider_message_id),
             provider_thread_id = coalesce($3, provider_thread_id), sent_at = ${ts("$4")}, needs_owner = false
            where id = $1 and status = 'send_unknown'`,
          [row.id, nonEmpty(inSent.id), nonEmpty(inSent.threadId), deps.nowMs],
        );
        return { status: "sent" as SendStatus, closedBy: "sent_folder" as const };
      }
      if (input.choice === "sent") {
        await tx.query(
          `update sends set status = 'sent', proof_source = 'owner_confirmed', sent_at = ${ts("$2")}, needs_owner = false where id = $1 and status = 'send_unknown'`,
          [row.id, deps.nowMs],
        );
        return { status: "sent" as SendStatus, closedBy: "owner" as const };
      }
      await tx.query(
        "update sends set status = 'queued', needs_owner = false, reconcile_attempts = 0, attempted_at = null, session_id = null where id = $1 and status = 'send_unknown'",
        [row.id],
      );
      return { status: "queued" as SendStatus, closedBy: "owner" as const };
    },
  });
}
