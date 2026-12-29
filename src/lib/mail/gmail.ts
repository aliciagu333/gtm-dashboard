/**
 * The ONE Gmail adapter (F-S4-02, EM-25, D109). Every Gmail call in the product goes through
 * this file: a lint test fails the build if any other product file names the Gmail API.
 *
 * - Host: https://www.googleapis.com/gmail/v1/users/me (D163). Google's docs show a
 *   Gmail-specific host instead, which the locked SEC-50 CSP would block.
 * - Scopes: gmail.send + gmail.readonly only (src/lib/auth/scopes.ts GMAIL_SCOPES). The drafts
 *   API is never called; messages are sent as raw RFC 5322 with our own Message-ID.
 * - Tokens: read from memory through getToken() on every call, never stored or logged. An
 *   expired token makes no call at all (UI-97): the caller asks the founder for one click.
 * - Every expected failure is RETURNED as a plain code (never thrown), so the outbox can decide
 *   what is definitely-not-sent, what is unknown (GC-B6) and what pauses the mailbox.
 */
import type { GoogleToken } from "@/lib/auth/token";
import { isPermanentMailError, type MailAdapter, type MailErrorCode, type MailMessage, type MailResult, type MessageRef } from "./adapter";

export type { MessageRef } from "./adapter";

export const GMAIL_API_BASE = "https://www.googleapis.com/gmail/v1/users/me";

export interface GmailRequest {
  method: "GET" | "POST";
  /** Path below GMAIL_API_BASE, e.g. "messages/send". */
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  accessToken: string;
}

export interface GmailHttpResponse {
  status: number;
  body: unknown;
  retryAfterMs?: number;
}

/** Sends one request; throws only when the network fails (no HTTP answer). */
export type GmailTransport = (req: GmailRequest) => Promise<GmailHttpResponse>;

export type GmailErrorCode = MailErrorCode;

/** A complete search reads at most this many pages of 100 (5,000 messages) before failing. */
export const SEARCH_MAX_PAGES = 50;

export type GmailResult<T> = MailResult<T>;

export interface GmailMessage extends MailMessage {
  /** text/calendar parts (format "full" only, BP-16 D512). Untrusted; parsed by code, never AI. */
  attachments?: { mimeType: string; filename?: string; data: string; attachmentId?: string }[];
}

const MESSAGES: Record<GmailErrorCode, string> = {
  needs_sign_in: "Google access ended. Reconnect Gmail to keep sending and checking replies.",
  token_expired: "Your Google sign-in needs a click to renew.",
  scope_missing: "We need send and read to stop on replies.",
  admin_blocked: "Your Google Workspace admin blocks this app from Gmail. Ask your admin to trust it.",
  rate_limited: "Gmail asked us to slow down. Checking paused for a few minutes.",
  not_found: "Gmail couldn't find that.",
  server_error: "Gmail had a problem answering.",
  network: "Couldn't reach Gmail.",
  bad_request: "Gmail refused that request.",
};

function errorReasons(body: unknown): string[] {
  const b = (body ?? {}) as Record<string, unknown>;
  const out: string[] = [];
  if (typeof b.error === "string") out.push(b.error);
  if (typeof b.error_description === "string") out.push(b.error_description);
  const e = b.error && typeof b.error === "object" ? (b.error as Record<string, unknown>) : null;
  if (e) {
    if (typeof e.message === "string") out.push(e.message);
    if (typeof e.status === "string") out.push(e.status);
    if (Array.isArray(e.errors)) {
      for (const x of e.errors as Record<string, unknown>[]) {
        if (typeof x?.reason === "string") out.push(x.reason);
        if (typeof x?.message === "string") out.push(x.message);
      }
    }
    if (Array.isArray(e.details)) {
      for (const d of e.details as Record<string, unknown>[]) if (typeof d?.reason === "string") out.push(d.reason);
    }
  }
  return out;
}

/** Map a Gmail HTTP error to a plain code (EM-06, EM-23, EM-26, DB-93, EM-72). */
export function classifyGmailError(status: number, body: unknown): GmailErrorCode {
  const reasons = errorReasons(body).join(" ");
  if (/invalid_grant/i.test(reasons) || status === 401) return "needs_sign_in";
  if (/domainPolicy|admin_policy_enforced|org_internal|accessNotConfigured.*admin/i.test(reasons)) return "admin_blocked";
  if (status === 429 || /rateLimitExceeded|userRateLimitExceeded|dailyLimitExceeded|RESOURCE_EXHAUSTED|quotaExceeded/i.test(reasons)) return "rate_limited";
  if (status === 403 && /insufficientPermissions|ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient.*scope/i.test(reasons)) return "scope_missing";
  if (status === 404) return "not_found";
  if (status >= 500) return "server_error";
  return "bad_request";
}

/** A fault in the app's Google project that no retry or reconnect fixes, said with the fix (D279). */
export function gmailSetupProblem(r: GmailResult<unknown>): string | null {
  if (r.ok || !/accessNotConfigured|SERVICE_DISABLED/.test(r.detail ?? "")) return null;
  return "Gmail is switched off in this app's Google project. Open console.cloud.google.com/apis/library, search for Gmail API, press Enable and wait a few minutes. The app then picks it up by itself.";
}

/** Errors that will never succeed on retry; the send is failed_not_sent (EM-06). */
export function isPermanentGmailError(code: GmailErrorCode): boolean {
  return isPermanentMailError(code);
}

function headerMap(payload: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const hs = (payload as { headers?: { name?: string; value?: string }[] } | undefined)?.headers ?? [];
  for (const h of hs) if (h?.name) out[h.name.toLowerCase()] = String(h.value ?? "");
  return out;
}

function b64urlToText(data: string): string {
  const b64 = data.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((data.length + 3) % 4);
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Every text/calendar part with inline data (decoded); parts Gmail stores apart are fetched later. */
function calendarParts(payload: unknown, out: { mimeType: string; filename?: string; data?: string; attachmentId?: string }[] = []) {
  const p = payload as { mimeType?: string; filename?: string; body?: { data?: string; attachmentId?: string }; parts?: unknown[] } | undefined;
  if (!p) return out;
  const isCal = /^text\/calendar\b/i.test(p.mimeType ?? "") || /^application\/ics\b/i.test(p.mimeType ?? "") || /\.ics$/i.test(p.filename ?? "");
  if (isCal && (p.body?.data || p.body?.attachmentId)) {
    out.push({ mimeType: "text/calendar", filename: p.filename || undefined, data: p.body?.data ? b64urlToText(p.body.data) : undefined, attachmentId: p.body?.attachmentId });
  }
  for (const part of p.parts ?? []) calendarParts(part, out);
  return out;
}

/** The first text/plain part of a message payload (decoded), or "". */
function plainText(payload: unknown): string {
  const p = payload as { mimeType?: string; body?: { data?: string }; parts?: unknown[] } | undefined;
  if (!p) return "";
  if ((!p.mimeType || p.mimeType.startsWith("text/plain")) && p.body?.data) return b64urlToText(p.body.data);
  for (const part of p.parts ?? []) {
    const t = plainText(part);
    if (t) return t;
  }
  return "";
}

export interface GmailAdapterOptions {
  transport: GmailTransport;
  getToken: () => GoogleToken | null;
  nowMs: () => number;
}

export class GmailAdapter implements MailAdapter {
  readonly provider = "gmail" as const;
  private readonly o: GmailAdapterOptions;

  constructor(o: GmailAdapterOptions) {
    this.o = o;
  }

  private async call<T>(method: "GET" | "POST", path: string, query: Record<string, string> | undefined, body: unknown, map: (b: unknown) => T): Promise<GmailResult<T>> {
    const token = this.o.getToken();
    if (!token) return { ok: false, code: "needs_sign_in", message: MESSAGES.needs_sign_in };
    if (this.o.nowMs() >= token.expiresAtMs) return { ok: false, code: "token_expired", message: MESSAGES.token_expired };
    let res: GmailHttpResponse;
    try {
      res = await this.o.transport({ method, path, query, body, accessToken: token.accessToken });
    } catch {
      return { ok: false, code: "network", message: MESSAGES.network };
    }
    if (res.status >= 200 && res.status < 300) return { ok: true, data: map(res.body) };
    const code = classifyGmailError(res.status, res.body);
    // `detail`: Gmail's own reason words (e.g. "dailyLimitExceeded", "Retry after <time>") for
    // the send path's quota handling (EM-03, EM-17). Never shown to the founder as is.
    const detail = errorReasons(res.body).join(" ").slice(0, 500);
    return { ok: false, code, message: MESSAGES[code], status: res.status, ...(res.retryAfterMs ? { retryAfterMs: res.retryAfterMs } : {}), ...(detail ? { detail } : {}) };
  }

  /** A cheap read that proves the token still works (EM-22) and gives the current historyId. */
  getProfile(): Promise<GmailResult<{ emailAddress: string; historyId: string }>> {
    return this.call("GET", "profile", undefined, undefined, (b) => {
      const x = b as { emailAddress?: string; historyId?: string | number };
      return { emailAddress: String(x.emailAddress ?? "").toLowerCase(), historyId: String(x.historyId ?? "") };
    });
  }

  /** Send one raw RFC 5322 message (base64url). Called once per outbox row, never retried here. */
  sendRaw(raw: string, threadId?: string | null): Promise<GmailResult<MessageRef>> {
    const body: Record<string, string> = { raw };
    if (threadId) body.threadId = threadId;
    return this.call("POST", "messages/send", undefined, body, (b) => {
      const x = b as { id?: string; threadId?: string };
      return { id: String(x.id ?? ""), threadId: String(x.threadId ?? "") };
    });
  }

  /** Search with Gmail's query syntax; follows pages up to `max` results. */
  /**
   * Search messages. With `complete`, pages until Gmail has no more (up to 50 pages of 100) and
   * fails rather than return a cut-off list, so a reply check never skips a reply it didn't see.
   */
  async search(q: string, max = 200, opts: { complete?: boolean } = {}): Promise<GmailResult<MessageRef[]>> {
    const out: MessageRef[] = [];
    let pageToken: string | undefined;
    const pages = opts.complete ? SEARCH_MAX_PAGES : 10;
    for (let page = 0; page < pages; page++) {
      const query: Record<string, string> = { q, maxResults: String(opts.complete ? 100 : Math.min(100, max)) };
      if (pageToken) query.pageToken = pageToken;
      const r = await this.call("GET", "messages", query, undefined, (b) => b as { messages?: MessageRef[]; nextPageToken?: string });
      if (!r.ok) return r;
      for (const m of r.data.messages ?? []) out.push({ id: String(m.id), threadId: String(m.threadId) });
      pageToken = r.data.nextPageToken;
      if (!pageToken) break;
      if (!opts.complete && out.length >= max) break;
    }
    if (opts.complete) {
      if (pageToken) return { ok: false, code: "server_error", message: "Too many new messages to check at once. We'll keep trying." };
      return { ok: true, data: out };
    }
    return { ok: true, data: out.slice(0, max) };
  }

  /** Find our own message in Sent by its Message-ID (proof of send, GC-B6, EM-62). */
  async findSentByMessageId(messageId: string): Promise<GmailResult<MessageRef | null>> {
    const bare = messageId.replace(/^<|>$/g, "");
    const r = await this.search(`in:sent rfc822msgid:${bare}`, 5);
    if (!r.ok) return r;
    return { ok: true, data: r.data[0] ?? null };
  }

  /** Messages added since a history checkpoint. A 404 means the checkpoint expired (EM-73). */
  async listHistory(startHistoryId: string): Promise<GmailResult<{ historyId: string; added: MessageRef[] }>> {
    const added: MessageRef[] = [];
    const seen = new Set<string>();
    let pageToken: string | undefined;
    let historyId = startHistoryId;
    for (let page = 0; page < 20; page++) {
      const query: Record<string, string> = { startHistoryId, historyTypes: "messageAdded", maxResults: "500" };
      if (pageToken) query.pageToken = pageToken;
      const r = await this.call("GET", "history", query, undefined, (b) => b as {
        historyId?: string | number;
        nextPageToken?: string;
        history?: { messagesAdded?: { message?: MessageRef }[]; messages?: MessageRef[] }[];
      });
      if (!r.ok) return r;
      for (const h of r.data.history ?? []) {
        const refs = (h.messagesAdded ?? []).map((x) => x.message).filter((m): m is MessageRef => !!m);
        for (const m of refs.length ? refs : (h.messages ?? [])) {
          if (!seen.has(m.id)) {
            seen.add(m.id);
            added.push({ id: String(m.id), threadId: String(m.threadId) });
          }
        }
      }
      if (r.data.historyId !== undefined) historyId = String(r.data.historyId);
      pageToken = r.data.nextPageToken;
      if (!pageToken) break;
    }
    return { ok: true, data: { historyId, added } };
  }

  /** One message: headers only ("metadata") or with its plain-text body ("full"). */
  getMessage(id: string, format: "metadata" | "full"): Promise<GmailResult<GmailMessage>> {
    return this.call("GET", `messages/${encodeURIComponent(id)}`, { format }, undefined, (b) => {
      const x = b as { id?: string; threadId?: string; labelIds?: string[]; internalDate?: string; snippet?: string; payload?: unknown };
      const msg: GmailMessage = {
        id: String(x.id ?? id),
        threadId: String(x.threadId ?? ""),
        labelIds: x.labelIds ?? [],
        internalDateMs: Number(x.internalDate ?? 0),
        headers: headerMap(x.payload),
        snippet: String(x.snippet ?? ""),
      };
      if (format === "full") {
        msg.bodyText = plainText(x.payload);
        const cal = calendarParts(x.payload);
        if (cal.length) {
          msg.attachments = cal.map((c) => ({ mimeType: c.mimeType, ...(c.filename ? { filename: c.filename } : {}), data: c.data ?? "", ...(!c.data && c.attachmentId ? { attachmentId: c.attachmentId } : {}) }));
        }
      }
      return msg;
    });
  }

  /** The account's send-as addresses (users.settings.sendAs.list; gmail.readonly is enough, BP-11 GC-A8). */
  listSendAs(): Promise<GmailResult<{ sendAsEmail: string; isPrimary: boolean; verificationStatus: string }[]>> {
    return this.call("GET", "settings/sendAs", undefined, undefined, (b) =>
      ((b as { sendAs?: { sendAsEmail?: string; isPrimary?: boolean; verificationStatus?: string }[] }).sendAs ?? []).map((a) => ({
        sendAsEmail: String(a.sendAsEmail ?? ""),
        isPrimary: a.isPrimary === true,
        verificationStatus: String(a.verificationStatus ?? ""),
      })),
    );
  }

  /** A message with its calendar parts filled in, fetching any part Gmail stores apart (BP-16). */
  async getMessageWithCalendar(id: string): Promise<GmailResult<GmailMessage>> {
    const r = await this.getMessage(id, "full");
    if (!r.ok) return r;
    const parts = r.data.attachments ?? [];
    for (let i = 0; i < parts.length; i++) {
      const aid = parts[i].attachmentId;
      if (!aid) continue;
      const a = await this.call("GET", `messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(aid)}`, undefined, undefined, (b) => String((b as { data?: string }).data ?? ""));
      if (!a.ok) return a;
      parts[i] = { mimeType: parts[i].mimeType, ...(parts[i].filename ? { filename: parts[i].filename } : {}), data: a.data ? b64urlToText(a.data) : "" };
    }
    return r;
  }

  listLabels(): Promise<GmailResult<{ id: string; name: string }[]>> {
    return this.call("GET", "labels", undefined, undefined, (b) =>
      ((b as { labels?: { id?: string; name?: string }[] }).labels ?? []).map((l) => ({ id: String(l.id), name: String(l.name ?? "") })),
    );
  }
}

/**
 * The real transport: browser fetch to www.googleapis.com with the bearer token in the header
 * (never in the URL, never logged). Throws only when there is no HTTP answer at all.
 */
export function gmailFetchTransport(fetchImpl: typeof fetch = (...a) => fetch(...a)): GmailTransport {
  return async (req) => {
    const url = new URL(`${GMAIL_API_BASE}/${req.path}`);
    for (const [k, v] of Object.entries(req.query ?? {})) url.searchParams.set(k, v);
    const init: RequestInit = {
      method: req.method,
      headers: { Authorization: `Bearer ${req.accessToken}`, ...(req.body !== undefined ? { "Content-Type": "application/json" } : {}) },
      cache: "no-store",
    };
    if (req.body !== undefined) init.body = JSON.stringify(req.body);
    const res = await fetchImpl(url.toString(), init);
    let body: unknown = {};
    try {
      body = await res.json();
    } catch {
      body = {};
    }
    const ra = Number(res.headers.get("retry-after"));
    return { status: res.status, body, ...(Number.isFinite(ra) && ra > 0 ? { retryAfterMs: ra * 1000 } : {}) };
  };
}
