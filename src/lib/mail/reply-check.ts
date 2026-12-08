/**
 * Reply capture (F-S5-12, GC-C1/GC-J1, ARCHITECTURE_V2_INTEGRITY §5). Runs on open, every 60 s
 * while the app is open, and immediately before each send. No AI is involved.
 *
 * - Incremental: Gmail history since the stored checkpoint (reply_checks kind "gmail"), plus an
 *   `in:spam` search since the last good check (D-resolution: kept until the real-Gmail spike
 *   confirms Spam deliveries always appear in history.list).
 * - Full search: the first check after connecting, and whenever the stored historyId has expired
 *   (404, EM-73): `(in:inbox OR in:spam) after:<last good check>`. Capture reads "Checking…"
 *   until a full search finishes; healthy only after it.
 * - Matching: a message is a reply when it is on the thread of one of our sends or comes from an
 *   address we sent to (never our own mail). A human reply is stored (body apart, untrusted) and
 *   the database trigger cancels every unsent send on that thread or to that sender at once;
 *   auto-replies are recognised by headers only and stop nothing.
 * - Errors: 401/invalid_grant pauses the mailbox (DB-93), an admin block pauses it (EM-06),
 *   a 429 backs off 1, 2, 4 … 15 minutes (EM-72), anything else leaves the last good check time
 *   alone so health turns stale after 5 minutes (EM-31, EM-68). The checkpoint only moves after
 *   every candidate message was handled, so a failure never skips a reply.
 * - Outlook (BP-26, D592): Inbox and Junk Email by Graph delta query, one delta link per folder in
 *   reply_checks (kind outlook). The first check and an expired link (EM-73) read each folder in
 *   full since the last good check; matching, storing and the reply stop are the same as Gmail's.
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import type { GmailAdapter, GmailMessage, MessageRef } from "./gmail";
import type { MailAdapter, MailErrorCode, MailMessage } from "./adapter";
import { OUTLOOK_REPLY_FOLDERS, type OutlookAdapter, type OutlookFolder } from "./outlook";
import { getMailbox, pauseMailbox, updateMailboxHealth, type MailboxRow } from "./mailbox";
import { addressOf } from "./mime";
import { detectOptOut } from "../compliance/optout";
import { suppressIn } from "../suppression/suppress";
import { nowMs as clockNow } from "@/lib/clock";
import { captureBookingEmails, finalizeCancellations, isBookingCandidate, recordUnreadableBooking } from "@/lib/booking/capture";
import { addressFrom, domainOf } from "@/lib/booking/parse";
import { toolForSenderDomain } from "@/lib/booking/tools";

export const CHECK_INTERVAL_MS = 60_000;
export const BACKOFF_MIN_MS = 60_000;
export const BACKOFF_MAX_MS = 15 * 60_000;
/** How far before the last good check a full search starts (clock skew, delivery delay). */
const SEARCH_MARGIN_MS = 10 * 60_000;
/** A first check looks back this far before the connection time. */
const FIRST_LOOKBACK_MS = 24 * 60 * 60_000;

export interface CapturedReply {
  replyId: string;
  /** The provider's message id (Gmail id / Graph id). */
  providerMessageId: string;
  /** @deprecated BP-03e name; the same value as providerMessageId. */
  gmailMessageId: string;
  threadId: string;
  from: string;
  auto: boolean;
  folder: "inbox" | "spam" | "other";
  sendId: string | null;
}

export type ReplyCheckCode = MailErrorCode | "not_connected" | "paused";

export interface ReplyCheckResult {
  ok: boolean;
  code?: ReplyCheckCode;
  fullSearch: boolean;
  replies: CapturedReply[];
  cancelledSends: number;
}

export interface ReplyCheckDeps {
  /** The founder's mailbox through the one adapter interface (Gmail or Outlook). */
  mail?: MailAdapter;
  /** BP-03e name for `mail`, kept for existing callers. */
  gmail?: MailAdapter;
  nowMs: number;
  notify?: (r: CapturedReply) => void;
}

export function nextBackoffMs(prevMs: number | null): number {
  if (!prevMs || prevMs < BACKOFF_MIN_MS) return BACKOFF_MIN_MS;
  return Math.min(prevMs * 2, BACKOFF_MAX_MS);
}

const AUTO_PRECEDENCE = /^(auto_reply|bulk|junk|list)$/i;

/** Auto-replies, bounces and bulk mail, recognised by headers only (no AI). */
export function isAutoReply(headers: Record<string, string>): { auto: boolean; reason: string | null } {
  const h = (k: string) => (headers[k] ?? "").trim();
  const as = h("auto-submitted").toLowerCase();
  if (as && as !== "no") return { auto: true, reason: "auto-submitted" };
  for (const k of ["x-autoreply", "x-autorespond", "x-autoreply-from", "x-mail-autoreply"]) if (h(k)) return { auto: true, reason: k };
  if (/^all$|oof|autoreply/i.test(h("x-auto-response-suppress"))) return { auto: true, reason: "x-auto-response-suppress" };
  if (AUTO_PRECEDENCE.test(h("precedence"))) return { auto: true, reason: "precedence" };
  if (h("list-id") || h("list-unsubscribe")) return { auto: true, reason: "list" };
  if (/multipart\/report/i.test(h("content-type"))) return { auto: true, reason: "delivery-report" };
  if (/^(mailer-daemon|postmaster)@/i.test(addressOf(h("from")))) return { auto: true, reason: "bounce" };
  return { auto: false, reason: null };
}

function folderOf(labelIds: string[]): "inbox" | "spam" | "other" {
  if (labelIds.includes("SPAM")) return "spam";
  if (labelIds.includes("INBOX")) return "inbox";
  return "other";
}

const secs = (t: number) => Math.max(0, Math.floor(t / 1000));
const tsSql = (p: string) => `to_timestamp(${p}::double precision / 1000)`;

interface Checkpoint {
  historyId: string | null;
  checkedAtMs: number | null;
}

async function readCheckpoint(db: Db, mailboxId: string): Promise<Checkpoint | null> {
  const r = await db.query<{ history_id: string | null; checked_at: unknown }>(
    "select history_id, checked_at from reply_checks where kind = 'gmail' and mailbox_id = $1",
    [mailboxId],
  );
  if (!r.rows.length) return null;
  const c = r.rows[0].checked_at as { getTime?: () => number } | string | null;
  return { historyId: r.rows[0].history_id, checkedAtMs: c === null ? null : typeof c === "string" ? Date.parse(c) : (c.getTime?.() ?? null) };
}

function fail(code: ReplyCheckCode, fullSearch: boolean, replies: CapturedReply[] = [], cancelledSends = 0): ReplyCheckResult {
  return { ok: false, code, fullSearch, replies, cancelledSends };
}

async function recordFailure(db: Db, m: MailboxRow, code: MailErrorCode, nowMs: number, retryAfterMs?: number): Promise<void> {
  if (code === "needs_sign_in") return pauseMailbox(db, m.id, "needs_sign_in");
  if (code === "admin_blocked") return pauseMailbox(db, m.id, "admin_blocked");
  if (code === "scope_missing") return pauseMailbox(db, m.id, "scope_missing");
  if (code === "rate_limited") {
    const wait = Math.max(nextBackoffMs(m.backoffMs), retryAfterMs ?? 0);
    await updateMailboxHealth(db, m.id, "backoff", async (tx) => {
      await tx.query(`update mailboxes set backoff_ms = $2, backoff_until = ${tsSql("$3")}, capture_reason = 'rate_limited', last_check_error = 'rate_limited' where id = $1`, [
        m.id,
        wait,
        nowMs + wait,
      ]);
    });
    return;
  }
  await updateMailboxHealth(db, m.id, "check-failed", async (tx) => {
    await tx.query("update mailboxes set last_check_error = $2 where id = $1", [m.id, code]);
  });
}

async function markChecking(db: Db, mailboxId: string): Promise<void> {
  await updateMailboxHealth(db, mailboxId, "checking", async (tx) => {
    await tx.query("update mailboxes set capture_status = 'checking' where id = $1 and capture_status <> 'checking'", [mailboxId]);
  });
}

async function markHealthy(tx: PgClient, m: MailboxRow, nowMs: number): Promise<void> {
  await tx.query(
    `update mailboxes set last_check_ok_at = ${tsSql("$2")}, first_full_check_at = coalesce(first_full_check_at, ${tsSql("$2")}),
       capture_status = 'healthy', capture_reason = null, backoff_until = null, backoff_ms = null, last_check_error = null
     where id = $1 and paused_reason is null`,
    [m.id, nowMs],
  );
}

async function recordSuccess(db: Db, m: MailboxRow, historyId: string, nowMs: number): Promise<void> {
  await updateMailboxHealth(db, m.id, "checked", async (tx) => {
    const up = await tx.query<{ id: string }>(
      `update reply_checks set history_id = $2, checked_at = ${tsSql("$3")} where kind = 'gmail' and mailbox_id = $1 returning id`,
      [m.id, historyId, nowMs],
    );
    if (!up.rows.length) {
      await tx.query(`insert into reply_checks (workspace_id, kind, mailbox_id, history_id, checked_at) values ($1, 'gmail', $2, $3, ${tsSql("$4")})`, [
        m.workspaceId,
        m.id,
        historyId,
        nowMs,
      ]);
    }
    await markHealthy(tx, m, nowMs);
  });
}

/** Already-known message ids: our own sends and replies we stored before. */
async function knownIds(db: Db, ws: string, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const r = await db.query<{ id: string }>(
    `select provider_message_id as id from sends where workspace_id = $1 and provider_message_id = any($2::text[])
     union select provider_message_id from replies where workspace_id = $1 and provider_message_id = any($2::text[])
     union select message_id from booking_emails where workspace_id = $1 and message_id = any($2::text[])
     union select message_id from meeting_suggestions where workspace_id = $1 and message_id = any($2::text[])`,
    [ws, ids],
  );
  return new Set(r.rows.map((x) => x.id));
}

async function matchSend(db: Db, ws: string, threadId: string, from: string): Promise<string | null> {
  const r = await db.query<{ id: string }>(
    `select id from sends where workspace_id = $1 and ((provider_thread_id is not null and provider_thread_id = $2) or lower(recipient) = $3)
     order by (provider_thread_id = $2) desc nulls last, created_at desc limit 1`,
    [ws, threadId, from],
  );
  return r.rows.length ? r.rows[0].id : null;
}

async function storeReply(
  db: Db,
  m: MailboxRow,
  msg: MailMessage,
  sendId: string,
  source: "gmail_check" | "full_search" | "watcher" | "outlook_check",
): Promise<{ reply: CapturedReply; cancelled: number } | null> {
  const from = addressOf(msg.headers.from);
  const auto = isAutoReply(msg.headers);
  const folder = folderOf(msg.labelIds);
  const out = await db.writeOnce(`reply:${m.id}:${msg.id}`, async (tx: PgClient) => {
    let cancelled = 0;
    if (!auto.auto) {
      const c = await tx.query<{ n: number }>(
        `select count(*)::int as n from sends where workspace_id = $1 and status = 'queued'
           and ((provider_thread_id is not null and provider_thread_id = $2) or lower(recipient) = $3)`,
        [m.workspaceId, msg.threadId, from],
      );
      cancelled = c.rows[0].n;
    }
    const ins = await tx.query<{ id: string }>(
      `insert into replies (workspace_id, mailbox_id, send_id, provider_message_id, thread_id, from_address, received_at, folder, is_auto_reply, auto_reason, source)
       values ($1, $2, $3, $4, $5, $6, ${tsSql("$7")}, $8, $9, $10, $11)
       on conflict (workspace_id, provider_message_id) do nothing returning id`,
      [m.workspaceId, m.id, sendId, msg.id, msg.threadId, from, msg.internalDateMs, folder, auto.auto, auto.reason, source],
    );
    if (!ins.rows.length) return null;
    const replyId = ins.rows[0].id;
    await tx.query("insert into reply_bodies (reply_id, workspace_id, subject, body_text) values ($1, $2, $3, $4)", [
      replyId,
      m.workspaceId,
      msg.headers.subject ?? null,
      msg.bodyText ?? msg.snippet ?? "",
    ]);
    await tx.query("select audit_append($1, 'system', null, $2, $3, $4::jsonb)", [
      m.workspaceId,
      auto.auto ? "reply.captured_auto" : "reply.captured",
      replyId,
      JSON.stringify({ folder, cancelled, source }),
    ]);
    // GC-D6 / EM-71 (BP-11): opt-outs are caught here by code, never by AI, in Inbox and Spam
    // alike, and processed in the same transaction as the reply. An auto-reply counts only when
    // it carries the mailto link's fixed subject (a mail client's unsubscribe button).
    const opt = detectOptOut({ subject: msg.headers.subject ?? "", body: msg.bodyText ?? msg.snippet ?? "" });
    if (opt.optOut && (!auto.auto || opt.by === "subject")) {
      const viaLink = opt.by === "subject";
      const person = await tx.query<{ id: string }>(
        "select id from people where workspace_id = $1 and lower(btrim(email)) = $2 order by created_at limit 1",
        [m.workspaceId, from],
      );
      await tx.query(
        `insert into opt_out_events (workspace_id, person_id, source, reply_id, received_at)
         values ($1, $2, $3, $4, ${tsSql("$5")}) on conflict do nothing`,
        [m.workspaceId, person.rows[0]?.id ?? null, viaLink ? "unsubscribe_link" : "reply", replyId, msg.internalDateMs],
      );
      const sup = await suppressIn(tx, m.workspaceId, { email: from }, viaLink ? "unsubscribe_link" : "reply_opt_out", { replyId, folder });
      cancelled += sup.cancelledSends;
    }
    return { replyId, cancelled };
  });
  if (!out.applied || !out.result) return null;
  return {
    reply: { replyId: out.result.replyId, providerMessageId: msg.id, gmailMessageId: msg.id, threadId: msg.threadId, from, auto: auto.auto, folder, sendId },
    cancelled: out.result.cancelled,
  };
}

/**
 * Look at candidate messages and store the ones that reply to our sends. Returns the first
 * Gmail error (the caller keeps the checkpoint where it was) or the captured replies.
 */
export async function captureMessages(
  db: Db,
  m: MailboxRow,
  gmail: GmailAdapter,
  refs: MessageRef[],
  source: "gmail_check" | "full_search" | "watcher",
  notify?: (r: CapturedReply) => void,
  nowMs: number = clockNow(),
): Promise<{ ok: true; replies: CapturedReply[]; cancelled: number } | { ok: false; code: MailErrorCode; retryAfterMs?: number; replies: CapturedReply[]; cancelled: number }> {
  const unique = [...new Map(refs.map((r) => [r.id, r])).values()];
  const known = await knownIds(db, m.workspaceId, unique.map((r) => r.id));
  const replies: CapturedReply[] = [];
  let cancelled = 0;
  for (const ref of unique) {
    if (known.has(ref.id)) continue;
    const meta = await gmail.getMessage(ref.id, "metadata");
    if (!meta.ok) {
      if (meta.code === "not_found") continue; // deleted meanwhile
      return { ok: false, code: meta.code, retryAfterMs: meta.retryAfterMs, replies, cancelled };
    }
    const msg = meta.data;
    if (msg.labelIds.includes("SENT") || msg.labelIds.includes("DRAFT")) continue;
    const from = addressOf(msg.headers.from);
    if (!from || from === m.address.toLowerCase()) continue;
    // BP-16: booking-tool emails and calendar invitations, in this same check (no new scope).
    if (isBookingCandidate(msg)) {
      const full = await gmail.getMessageWithCalendar(ref.id);
      if (!full.ok) {
        if (full.code === "not_found") continue;
        return { ok: false, code: full.code, retryAfterMs: full.retryAfterMs, replies, cancelled };
      }
      try {
        await captureBookingEmails(db, { ws: m.workspaceId, messages: [full.data], nowMs, founderAddress: m.address });
      } catch {
        // A booking we cannot handle is flagged on the capture-health line; it never blocks reply capture.
        await recordUnreadableBooking(db, m.workspaceId, full.data);
      }
      // Mail from the booking tool itself is never a prospect's reply; anything else still is checked.
      if (toolForSenderDomain(domainOf(addressFrom(full.data.headers.from)))) continue;
    }
    const sendId = await matchSend(db, m.workspaceId, msg.threadId, from);
    if (!sendId) continue; // not about our outreach: the rest of the inbox is never stored
    const full = await gmail.getMessage(ref.id, "full");
    if (!full.ok) {
      if (full.code === "not_found") continue;
      return { ok: false, code: full.code, retryAfterMs: full.retryAfterMs, replies, cancelled };
    }
    const stored = await storeReply(db, m, full.data, sendId, source);
    if (!stored) continue;
    replies.push(stored.reply);
    cancelled += stored.cancelled;
    if (!stored.reply.auto) notify?.(stored.reply);
  }
  return { ok: true, replies, cancelled };
}

/** One reply check for the founder's mailbox. Never throws for an expected Gmail failure. */
export async function runReplyCheck(db: Db, mailboxId: string, deps: ReplyCheckDeps): Promise<ReplyCheckResult> {
  const { nowMs } = deps;
  const mail = deps.mail ?? deps.gmail;
  if (!mail) throw new Error("runReplyCheck: no mail adapter given");
  const m = await getMailbox(db, mailboxId);
  if (!m) return fail("not_connected", false);
  if (m.pausedReason === "disconnected") return fail("paused", false);
  if (m.pausedReason) return fail(m.pausedReason === "admin_blocked" ? "admin_blocked" : "needs_sign_in", false);
  if (m.backoffUntilMs !== null && m.backoffUntilMs > nowMs) return fail("rate_limited", false);
  if (mail.provider === "outlook") return runOutlookCheck(db, m, mail as OutlookAdapter, deps);
  const gmail = mail as GmailAdapter;

  const cp = await readCheckpoint(db, mailboxId);
  let fullSearch = false;
  let refs: MessageRef[] = [];
  let newHistoryId = "";

  const runFull = async (sinceMs: number): Promise<ReplyCheckResult | null> => {
    fullSearch = true;
    const prof = await gmail.getProfile(); // checkpoint first, so nothing slips between search and save
    if (!prof.ok) {
      await recordFailure(db, m, prof.code, nowMs, prof.retryAfterMs);
      return fail(prof.code, true);
    }
    newHistoryId = prof.data.historyId;
    const found = await gmail.search(`(in:inbox OR in:spam) after:${secs(sinceMs - SEARCH_MARGIN_MS)}`, 500, { complete: true });
    if (!found.ok) {
      await recordFailure(db, m, found.code, nowMs, found.retryAfterMs);
      return fail(found.code, true);
    }
    refs = found.data;
    return null;
  };

  if (!cp?.historyId || m.firstFullCheckAtMs === null) {
    const since = m.lastCheckOkAtMs ?? m.connectedAtMs - FIRST_LOOKBACK_MS;
    const early = await runFull(since);
    if (early) return early;
  } else {
    const h = await gmail.listHistory(cp.historyId);
    if (!h.ok && h.code === "not_found") {
      // EM-73: the checkpoint expired. Not healthy until the full search completes.
      await markChecking(db, m.id);
      const early = await runFull(m.lastCheckOkAtMs ?? cp.checkedAtMs ?? m.connectedAtMs - FIRST_LOOKBACK_MS);
      if (early) return early;
    } else if (!h.ok) {
      await recordFailure(db, m, h.code, nowMs, h.retryAfterMs);
      return fail(h.code, false);
    } else {
      newHistoryId = h.data.historyId;
      refs = h.data.added;
      const since = m.lastCheckOkAtMs ?? cp.checkedAtMs ?? nowMs;
      const spam = await gmail.search(`in:spam after:${secs(since - 2 * 60_000)}`, 200, { complete: true });
      if (!spam.ok) {
        await recordFailure(db, m, spam.code, nowMs, spam.retryAfterMs);
        return fail(spam.code, false);
      }
      refs = refs.concat(spam.data);
    }
  }

  const cap = await captureMessages(db, m, gmail, refs, fullSearch ? "full_search" : "gmail_check", deps.notify, nowMs);
  if (!cap.ok) {
    await recordFailure(db, m, cap.code, nowMs, cap.retryAfterMs);
    return fail(cap.code, fullSearch, cap.replies, cap.cancelled);
  }
  await recordSuccess(db, m, newHistoryId, nowMs);
  // BP-16: a cancellation with no new booking within 15 minutes is a real cancellation (JOB-20).
  await finalizeCancellations(db, m.workspaceId, nowMs);
  return { ok: true, fullSearch, replies: cap.replies, cancelledSends: cap.cancelled };
}

interface OutlookCheckpoint {
  deltaLink: string | null;
  checkedAtMs: number | null;
}

async function readOutlookCheckpoints(db: Db, mailboxId: string): Promise<Map<string, OutlookCheckpoint>> {
  const r = await db.query<{ folder: string | null; delta_link: string | null; checked_at: unknown }>(
    "select folder, delta_link, checked_at from reply_checks where kind = 'outlook' and mailbox_id = $1",
    [mailboxId],
  );
  const out = new Map<string, OutlookCheckpoint>();
  for (const row of r.rows) {
    const c = row.checked_at as { getTime?: () => number } | string | null;
    out.set(String(row.folder), { deltaLink: row.delta_link, checkedAtMs: c === null ? null : typeof c === "string" ? Date.parse(c) : (c.getTime?.() ?? null) });
  }
  return out;
}

async function recordOutlookSuccess(db: Db, m: MailboxRow, links: Map<OutlookFolder, string>, nowMs: number): Promise<void> {
  await updateMailboxHealth(db, m.id, "checked", async (tx) => {
    for (const [folder, link] of links) {
      const up = await tx.query<{ id: string }>(
        `update reply_checks set delta_link = $3, checked_at = ${tsSql("$4")} where kind = 'outlook' and mailbox_id = $1 and folder = $2 returning id`,
        [m.id, folder, link, nowMs],
      );
      if (!up.rows.length) {
        await tx.query(
          `insert into reply_checks (workspace_id, kind, mailbox_id, folder, delta_link, checked_at) values ($1, 'outlook', $2, $3, $4, ${tsSql("$5")})`,
          [m.workspaceId, m.id, folder, link, nowMs],
        );
      }
    }
    await markHealthy(tx, m, nowMs);
  });
}

/**
 * Outlook's reply check (BP-26, D592): each folder's delta since its stored link; the first check
 * and an expired link (410, EM-73) read the folder in full since the last good check. Capture is
 * "Checking…" until that full read completes. Links only move after every message was handled.
 */
async function runOutlookCheck(db: Db, m: MailboxRow, mail: OutlookAdapter, deps: ReplyCheckDeps): Promise<ReplyCheckResult> {
  const { nowMs } = deps;
  const cps = await readOutlookCheckpoints(db, m.id);
  let fullSearch = false;
  const links = new Map<OutlookFolder, string>();
  const messages: MailMessage[] = [];
  for (const folder of OUTLOOK_REPLY_FOLDERS) {
    const cp = cps.get(folder);
    const fullSince = (m.lastCheckOkAtMs ?? cp?.checkedAtMs ?? m.connectedAtMs - FIRST_LOOKBACK_MS) - SEARCH_MARGIN_MS;
    let r;
    if (cp?.deltaLink && m.firstFullCheckAtMs !== null) {
      r = await mail.listChanges(folder, cp.deltaLink, null);
      if (!r.ok && r.code === "not_found") {
        // EM-73: the delta link expired. Not healthy until the full read completes.
        await markChecking(db, m.id);
        fullSearch = true;
        r = await mail.listChanges(folder, null, fullSince);
      }
    } else {
      fullSearch = true;
      r = await mail.listChanges(folder, null, fullSince);
    }
    if (!r.ok) {
      await recordFailure(db, m, r.code, nowMs, r.retryAfterMs);
      return fail(r.code, fullSearch);
    }
    links.set(folder, r.data.deltaLink);
    messages.push(...r.data.messages);
  }

  const unique = [...new Map(messages.map((x) => [x.id, x])).values()];
  const known = await knownIds(db, m.workspaceId, unique.map((x) => x.id));
  const replies: CapturedReply[] = [];
  let cancelled = 0;
  for (const msg of unique) {
    if (known.has(msg.id)) continue;
    const from = addressOf(msg.headers.from);
    if (!from || from === m.address.toLowerCase()) continue;
    const sendId = await matchSend(db, m.workspaceId, msg.threadId, from);
    if (!sendId) continue; // not about our outreach: the rest of the mailbox is never stored
    const stored = await storeReply(db, m, msg, sendId, fullSearch ? "full_search" : "outlook_check");
    if (!stored) continue;
    replies.push(stored.reply);
    cancelled += stored.cancelled;
    if (!stored.reply.auto) deps.notify?.(stored.reply);
  }
  await recordOutlookSuccess(db, m, links, nowMs);
  return { ok: true, fullSearch, replies, cancelledSends: cancelled };
}
