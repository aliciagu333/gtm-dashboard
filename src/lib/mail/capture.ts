/**
 * Reply-capture health (GC-J1 as amended in GUARDRAILS §0, F-S5-12, EM-31). For a connected Gmail
 * or Outlook mailbox (BP-26):
 * healthy = the first full check finished and the last successful Inbox + Spam check is under
 * 5 minutes old. Anything else is not healthy, and sending waits. The words are what the founder
 * reads on Settings → Sending and in the Blockers panel (BP-04b).
 */
import type { Db } from "@/lib/db/open";
import { getMailbox, type MailboxRow } from "./mailbox";

export const CAPTURE_STALE_MS = 5 * 60_000;

export type CaptureState = "not_connected" | "checking" | "healthy" | "paused" | "bad";

export interface CaptureView {
  state: CaptureState;
  /** Health in plain words, e.g. "Healthy", "Checking…", "Replies not checked". */
  words: string;
  /** Machine reason: needs_sign_in, admin_blocked, scope_missing, rate_limited, stale. */
  reason: string | null;
  /** One fix, in words, when not healthy. */
  fix: string | null;
  lastCheckOkAtMs: number | null;
  watcherLastRunAtMs: number | null;
  address: string | null;
}

function minutes(msVal: number): number {
  return Math.max(1, Math.round(msVal / 60_000));
}

export function captureHealth(m: MailboxRow | null, nowMs: number): CaptureView {
  if (m?.mailProvider === "outlook") return outlookHealth(m, nowMs);
  const base = { lastCheckOkAtMs: m?.lastCheckOkAtMs ?? null, watcherLastRunAtMs: m?.watcherLastRunAtMs ?? null, address: m?.address ?? null };
  if (!m) return { ...base, state: "not_connected", words: "Gmail not connected", reason: null, fix: "Connect Gmail so we can stop on replies." };
  if (m.pausedReason === "disconnected") {
    return { ...base, state: "bad", words: "Gmail is disconnected, so nothing sends.", reason: "disconnected", fix: "Connect Gmail again to send." };
  }
  if (m.pausedReason === "needs_sign_in") {
    return {
      ...base,
      state: "bad",
      words: "Google access ended, so we can't check replies or send.",
      reason: "needs_sign_in",
      fix: "Reconnect Gmail. If you changed your Google password, this is expected.",
    };
  }
  if (m.pausedReason === "admin_blocked") {
    return {
      ...base,
      state: "bad",
      words: "Your Google Workspace admin blocks this app from Gmail.",
      reason: "admin_blocked",
      fix: "Ask your Google Workspace admin to trust this app, then reconnect Gmail.",
    };
  }
  if (m.pausedReason === "scope_missing") {
    return {
      ...base,
      state: "bad",
      words: "Gmail is connected without send and read.",
      reason: "scope_missing",
      fix: "Reconnect Gmail and tick both boxes when Google asks.",
    };
  }
  if (m.firstFullCheckAtMs === null || m.captureStatus === "checking") {
    return { ...base, state: "checking", words: "Checking…", reason: null, fix: null };
  }
  if (m.backoffUntilMs !== null && m.backoffUntilMs > nowMs) {
    return {
      ...base,
      state: "paused",
      words: `Checking paused for ${minutes(m.backoffUntilMs - nowMs)} min: Gmail asked us to slow down.`,
      reason: "rate_limited",
      fix: "Nothing to do. Sending waits until checks resume.",
    };
  }
  if (m.lastCheckOkAtMs === null || nowMs - m.lastCheckOkAtMs >= CAPTURE_STALE_MS) {
    const ago = m.lastCheckOkAtMs === null ? "" : ` for ${minutes(nowMs - m.lastCheckOkAtMs)} min`;
    return {
      ...base,
      state: "bad",
      words: "Replies not checked",
      reason: "stale",
      fix: `We couldn't reach Gmail${ago}. Keep this tab open and check your connection; sending waits until a check works.`,
    };
  }
  return { ...base, state: "healthy", words: "Healthy", reason: null, fix: null };
}

/** The same rules for an Outlook mailbox (BP-26), in Outlook's words. */
function outlookHealth(m: MailboxRow, nowMs: number): CaptureView {
  const base = { lastCheckOkAtMs: m.lastCheckOkAtMs, watcherLastRunAtMs: null, address: m.address };
  const bad = (reason: string, words: string, fix: string): CaptureView => ({ ...base, state: "bad", words, reason, fix });
  switch (m.pausedReason) {
    case "needs_sign_in":
      return bad("needs_sign_in", "Microsoft access ended, so we can't check replies or send.", "Reconnect Outlook. If you changed your Microsoft password, this is expected.");
    case "admin_blocked":
      return bad("admin_blocked", "Your organization's IT admin blocks this app from Outlook.", "Ask your IT admin to approve this app, then reconnect Outlook.");
    case "scope_missing":
      return bad("scope_missing", "Outlook is connected without send and read.", "Reconnect Outlook and accept both when Microsoft asks.");
    case "disconnected":
      return bad("disconnected", "Outlook is disconnected, so nothing sends.", "Connect Outlook again to send.");
    default:
      break;
  }
  if (m.firstFullCheckAtMs === null || m.captureStatus === "checking") return { ...base, state: "checking", words: "Checking…", reason: null, fix: null };
  if (m.backoffUntilMs !== null && m.backoffUntilMs > nowMs) {
    return {
      ...base,
      state: "paused",
      words: `Checking paused for ${minutes(m.backoffUntilMs - nowMs)} min: Outlook asked us to slow down.`,
      reason: "rate_limited",
      fix: "Nothing to do. Sending waits until checks resume.",
    };
  }
  if (m.lastCheckOkAtMs === null || nowMs - m.lastCheckOkAtMs >= CAPTURE_STALE_MS) {
    const ago = m.lastCheckOkAtMs === null ? "" : ` for ${minutes(nowMs - m.lastCheckOkAtMs)} min`;
    return bad("stale", "Replies not checked", `We couldn't reach Outlook${ago}. Keep this tab open and check your connection; sending waits until a check works.`);
  }
  return { ...base, state: "healthy", words: "Healthy", reason: null, fix: null };
}

/** CAPTURE.view: read-only (no write, no audit row). */
export async function getCaptureView(db: Db, mailboxId: string, o: { nowMs: number }): Promise<CaptureView> {
  return captureHealth(await getMailbox(db, mailboxId), o.nowMs);
}

export type ReplyGateCode = "REPLY_CAPTURE_UNHEALTHY" | "GMAIL_NEEDS_SIGN_IN" | "MAILBOX_BLOCKED_BY_ADMIN" | "MAILBOX_DISCONNECTED";

/** The reply-capture part of canSend (BP-12a re-tests it inside the full gate). */
export function replyGate(view: CaptureView): { ok: true } | { ok: false; code: ReplyGateCode; message: string } {
  if (view.state === "healthy") return { ok: true };
  if (view.reason === "needs_sign_in" || view.reason === "scope_missing") {
    return { ok: false, code: "GMAIL_NEEDS_SIGN_IN", message: "Reconnect Gmail to keep sending." };
  }
  if (view.reason === "disconnected") {
    return { ok: false, code: "MAILBOX_DISCONNECTED", message: "This mailbox is disconnected. Connect it again to send." };
  }
  if (view.reason === "admin_blocked") {
    return { ok: false, code: "MAILBOX_BLOCKED_BY_ADMIN", message: "Your Google Workspace admin blocks Gmail for this app." };
  }
  return { ok: false, code: "REPLY_CAPTURE_UNHEALTHY", message: "Replies not checked" };
}
