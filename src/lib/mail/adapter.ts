/**
 * The ONE mail adapter interface (SEC-48, BP-26 step 1): the outbox, the send session and the
 * reply check talk to a mailbox only through this surface, so switching between the founder's
 * Gmail (src/lib/mail/gmail.ts) and Outlook (src/lib/mail/outlook.ts) is a configuration change.
 *
 * - Every expected failure is RETURNED as a plain code (never thrown), so the outbox can decide
 *   what is definitely-not-sent, what is unknown (GC-B6) and what pauses the mailbox.
 * - `sendRaw` takes the base64url RFC 5322 message built by src/lib/mail/mime.ts; it carries our
 *   Message-ID and `X-GTM-Id: <that Message-ID>` (D595), so `findSentByMessageId` can prove a
 *   send even when the provider rewrites Message-ID (Exchange, D592).
 */
export type MailProvider = "gmail" | "outlook";

export type MailErrorCode =
  | "needs_sign_in"
  | "token_expired"
  | "scope_missing"
  | "admin_blocked"
  | "rate_limited"
  | "not_found"
  | "server_error"
  | "network"
  | "bad_request";

export type MailResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: MailErrorCode; message: string; status?: number; retryAfterMs?: number; detail?: string };

/** The provider's handle for one message and its thread (Gmail threadId / Graph conversationId). */
export interface MessageRef {
  id: string;
  threadId: string;
}

/** One message as the reply check reads it, whatever the provider. Text is untrusted. */
export interface MailMessage {
  id: string;
  threadId: string;
  /** Gmail labels; other providers map their folder to INBOX / SPAM / SENT. */
  labelIds: string[];
  internalDateMs: number;
  /** Lower-cased header names; the last value wins. */
  headers: Record<string, string>;
  snippet: string;
  /** Plain-text body when it was read. Untrusted. */
  bodyText?: string;
}

export interface MailAdapter {
  readonly provider: MailProvider;
  /** A cheap read that proves the token still works (EM-22). historyId is Gmail-only ("" elsewhere). */
  getProfile(): Promise<MailResult<{ emailAddress: string; historyId: string }>>;
  /**
   * Send one raw message (base64url RFC 5322). Called once per outbox row, never retried.
   * The ids are "" when the provider does not return them (Graph's sendMail answers 202 with no
   * body); the proof search fills them in.
   */
  sendRaw(raw: string, threadId?: string | null): Promise<MailResult<MessageRef>>;
  /** Find our own message in the Sent folder by our Message-ID (proof of send, DB-114, EM-70). */
  findSentByMessageId(messageId: string): Promise<MailResult<MessageRef | null>>;
}

/** Errors that will never succeed on retry; the send is failed_not_sent (EM-06). */
export function isPermanentMailError(code: MailErrorCode): boolean {
  return code === "admin_blocked" || code === "bad_request" || code === "scope_missing";
}

/** The provider's name as the founder reads it. */
export function providerLabel(p: MailProvider | null | undefined): string {
  return p === "outlook" ? "Outlook" : "Gmail";
}
