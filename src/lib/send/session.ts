/**
 * Send sessions (ARCHITECTURE_V2_INTEGRITY §1 item 2, BP-03e). Google's browser sign-in lasts
 * about an hour and can only be renewed by a click, so sending runs in a session the founder
 * starts with "Start sending" (and extends with "Keep sending"). Nothing sends without that
 * day's click. A session needs: the click, a fresh token, this device holding the BP-01b sending
 * lock (DB-114), and a token that Gmail accepts right now (EM-22: every new token is probed at
 * once with a cheap read, so a password change shows "Reconnect" before anything is sent).
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext } from "@/lib/db/action";
import type { GoogleToken } from "@/lib/auth/token";
import { needsRenewal, RENEW_BEFORE_MS } from "@/lib/auth/token";
import { canSendFrom, type Lease } from "@/lib/backup/lease";
import type { MailAdapter } from "@/lib/mail/adapter";
import { getMailbox, pauseMailbox } from "@/lib/mail/mailbox";
import { operatorAllows, operatorBlockMessage, type OperatorCheck } from "@/lib/ops/operator-status";

/** A session ends at most 55 minutes after the click (the token lasts about an hour). */
export const SESSION_MAX_MS = 55 * 60_000;

export interface SendSession {
  id: string;
  deviceId: string;
  startedAtMs: number;
  untilMs: number;
  /** The founder's calendar day (in their time zone) the click belongs to. */
  dayKey: string;
}

export type SessionStartCode =
  | "no_click"
  | "lock_elsewhere"
  | "token_expiring"
  | "needs_sign_in"
  | "admin_blocked"
  | "wrong_account"
  | "not_connected"
  | "gmail_unreachable"
  | "operator_off"
  | "operator_unreachable";

export type SessionStartResult = { ok: true; session: SendSession } | { ok: false; code: SessionStartCode; message: string };

export interface StartSessionInput {
  /** True only when called from the founder's own click on Start/Keep sending. */
  clicked: boolean;
  token: GoogleToken | null;
  lease: Lease | null;
  deviceId: string;
  nowMs: number;
  zone: string;
  /** The founder's mailbox through the one adapter interface (Gmail or Outlook). */
  mail?: MailAdapter;
  /** BP-03e name for `mail`, kept for existing callers. */
  gmail?: MailAdapter;
  mailboxId: string;
  /**
   * The operator status flag (GC-I2, BP-09b): reads public/status.json through the one shared
   * helper (src/lib/ops/operator-status.ts). Checked before anything else; off, missing,
   * malformed or unreachable refuses the session (the reader never throws; a throw here
   * also starts nothing). The app always passes it
   * (SendingController); it is optional only for BP-03e's unit rigs that predate the flag.
   */
  operator?: () => Promise<OperatorCheck>;
}

/** The calendar day of an instant in a time zone, e.g. "2026-12-07". */
export function dayKey(ms: number, zone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
}

function sessionId(nowMs: number): string {
  const a = new Uint8Array(8);
  globalThis.crypto.getRandomValues(a);
  return `ss_${nowMs.toString(36)}_${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

export async function startSendSession(db: Db, ctx: ActionContext, i: StartSessionInput): Promise<SessionStartResult> {
  if (!i.clicked) return { ok: false, code: "no_click", message: "Press Start sending to send today's emails." };
  if (i.operator) {
    const check = await i.operator();
    if (!operatorAllows(check, i.nowMs)) {
      const code = check && !check.ok && check.reason === "off" ? "operator_off" : "operator_unreachable";
      return { ok: false, code, message: operatorBlockMessage(check) };
    }
  }
  if (!canSendFrom(i.lease, i.deviceId, i.nowMs)) {
    const where = i.lease ? `on ${i.lease.deviceName}` : "not on this device yet";
    return { ok: false, code: "lock_elsewhere", message: `Sending is ${where}. Move it here first.` };
  }
  const mailbox = await getMailbox(db, i.mailboxId);
  if (!mailbox) return { ok: false, code: "not_connected", message: "Connect Gmail first." };
  if (!i.token || needsRenewal(i.token, i.nowMs)) {
    return { ok: false, code: "token_expiring", message: "Click Keep sending to renew Google access." };
  }

  const mail = i.mail ?? i.gmail;
  if (!mail) throw new Error("startSendSession: no mail adapter given");
  const outlook = mail.provider === "outlook";
  const probe = await mail.getProfile();
  if (!probe.ok) {
    if (probe.code === "needs_sign_in") {
      await pauseMailbox(db, i.mailboxId, "needs_sign_in");
      const message = outlook ? "Microsoft access ended. Reconnect Outlook to start sending." : "Google access ended. Reconnect Gmail to start sending.";
      return { ok: false, code: "needs_sign_in", message };
    }
    if (probe.code === "admin_blocked") {
      await pauseMailbox(db, i.mailboxId, "admin_blocked");
      const message = outlook
        ? "Your organization's IT admin blocks this app from Outlook. Ask them to approve it."
        : "Your Google Workspace admin blocks this app from Gmail. Ask them to trust it.";
      return { ok: false, code: "admin_blocked", message };
    }
    if (probe.code === "token_expired") {
      return { ok: false, code: "token_expiring", message: outlook ? "Click Keep sending to renew Microsoft access." : "Click Keep sending to renew Google access." };
    }
    return { ok: false, code: "gmail_unreachable", message: outlook ? "Couldn't reach Outlook. Try again in a minute." : "Couldn't reach Gmail. Try again in a minute." };
  }
  if (probe.data.emailAddress && probe.data.emailAddress !== mailbox.address.toLowerCase()) {
    return { ok: false, code: "wrong_account", message: `Sign in with ${mailbox.address} to send from it.` };
  }
  if (mailbox.pausedReason) {
    return { ok: false, code: "needs_sign_in", message: outlook ? "Reconnect Outlook to start sending." : "Reconnect Gmail to start sending." };
  }

  const session: SendSession = {
    id: sessionId(i.nowMs),
    deviceId: i.deviceId,
    startedAtMs: i.nowMs,
    untilMs: Math.min(i.nowMs + SESSION_MAX_MS, i.token.expiresAtMs - RENEW_BEFORE_MS),
    dayKey: dayKey(i.nowMs, i.zone),
  };
  const r = await runAction(db, ctx, {
    name: "send.session.start",
    idempotencyId: `send.session.start:${session.id}`,
    subject: session.id,
    run: async () => session,
  });
  if (!r.ok) return { ok: false, code: "no_click", message: r.message };
  return { ok: true, session };
}

export type SessionGate = { ok: true } | { ok: false; code: "START_SENDING" | "KEEP_SENDING"; message: string };

/**
 * May a send go out now under this session? (UI-97: an expiring token waits for one click.)
 * With `operator` given (BP-09b, GC-I2), the last operator check must be "on" and at most
 * 60 s old; otherwise the session stops and the founder sees the operator's message, and
 * pressing Start sending checks the flag again. `null` counts as never checked (stops).
 */
export function sessionAllows(
  session: SendSession | null,
  token: GoogleToken | null,
  o: { nowMs: number; zone: string; operator?: OperatorCheck | null },
): SessionGate {
  if (o.operator !== undefined && !operatorAllows(o.operator, o.nowMs)) {
    return { ok: false, code: "START_SENDING", message: operatorBlockMessage(o.operator) };
  }
  if (!session || session.dayKey !== dayKey(o.nowMs, o.zone)) {
    return { ok: false, code: "START_SENDING", message: "Press Start sending" };
  }
  if (!token || o.nowMs >= session.untilMs || needsRenewal(token, o.nowMs)) {
    return { ok: false, code: "KEEP_SENDING", message: "Click Keep sending" };
  }
  return { ok: true };
}
