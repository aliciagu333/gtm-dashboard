/**
 * The ONE Outlook adapter (F-S4-01, D592, EM-25). Every Microsoft Graph call in the product goes
 * through this file; a lint (tooling/checks/site.mjs, tests/bugs/EM-25.bp26.test.ts) refuses the
 * Graph host anywhere else.
 *
 * - Scopes: Mail.Send + Mail.Read only (src/lib/auth/microsoft.ts OUTLOOK_SCOPES). So the only
 *   write is POST /me/sendMail; everything else is a GET. Nothing here creates, moves, copies or
 *   edits a message, and mailbox settings are never read.
 * - Sending: the same RFC 5322 message the Gmail path builds (src/lib/mail/mime.ts), posted as
 *   base64 MIME to sendMail. Graph keeps only `x-` custom headers (at most 5) and Exchange may
 *   assign its own Message-ID, so every message carries `X-GTM-Id: <our Message-ID>` (D595).
 * - Proof of send and the pre-send duplicate check read recent Sent Items with their internet
 *   headers and look for that X-GTM-Id (Sent Items cannot be filtered by a custom header).
 * - Replies: Inbox and Junk Email by delta query, one delta link per folder kept in reply_checks
 *   (kind outlook). An expired link (410 SyncStateNotFound) is reported as not_found and the
 *   reply check runs a full scan since the last good check (EM-73).
 * - There is no app-closed Reply watcher for Outlook in v1 (OUTLOOK_NO_WATCHER_NOTE); the fresh
 *   check before every send (EM-69) stays mandatory.
 * - Tokens: read from memory through getToken() on every call, never stored or logged. An
 *   expired token makes no call at all. Every expected failure is RETURNED as a plain code.
 */
import type { MailAdapter, MailErrorCode, MailMessage, MailResult, MessageRef } from "./adapter";

export const GRAPH_ORIGIN = "https://graph.microsoft.com";
export const GRAPH_API_BASE = `${GRAPH_ORIGIN}/v1.0/`;

/** What the app says about replies on Outlook (plain words, no Reply watcher in v1). */
export const OUTLOOK_NO_WATCHER_NOTE =
  "Outlook has no Reply watcher yet. Replies are checked while this app is open, and again right before each email is sent.";

export type OutlookFolder = "inbox" | "junkemail";
export const OUTLOOK_REPLY_FOLDERS: readonly OutlookFolder[] = ["inbox", "junkemail"];

/** Recent Sent Items read per proof search (pages of 50). */
const SENT_PAGE = 50;
const SENT_MAX_PAGES = 4;
/** A delta read follows at most this many pages before failing (never a cut-off list). */
const DELTA_MAX_PAGES = 50;

const SELECT = "id,conversationId,internetMessageId,subject,from,receivedDateTime,sentDateTime,internetMessageHeaders,body,bodyPreview";

export interface OutlookToken {
  accessToken: string;
  expiresAtMs: number;
  email?: string;
  scopes?: string[];
}

export interface OutlookRequest {
  method: "GET" | "POST";
  /** Absolute URL on GRAPH_API_BASE. */
  url: string;
  headers: Record<string, string>;
  body?: string;
}

export interface OutlookHttpResponse {
  status: number;
  headers?: Record<string, string>;
  body?: unknown;
}

/** Sends one request; throws only when the network fails (no HTTP answer). */
export type OutlookTransport = (req: OutlookRequest) => Promise<OutlookHttpResponse>;

export interface OutlookAdapterOptions {
  transport: OutlookTransport;
  getToken: () => OutlookToken | null;
  nowMs: () => number;
}

const MESSAGES: Record<MailErrorCode, string> = {
  needs_sign_in: "Microsoft access ended. Reconnect Outlook to keep sending and checking replies.",
  token_expired: "Your Microsoft sign-in needs a click to renew.",
  scope_missing: "We need send and read to stop on replies.",
  admin_blocked: "Your organization's IT admin blocks this app from Outlook. Ask your admin to approve it.",
  rate_limited: "Outlook asked us to slow down. Checking paused for a few minutes.",
  not_found: "Outlook couldn't find that.",
  server_error: "Outlook had a problem answering.",
  network: "Couldn't reach Outlook.",
  bad_request: "Outlook refused that request.",
};

function errorText(body: unknown): string {
  const e = (body as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
  return [e?.code, e?.message].filter((x) => typeof x === "string").join(" ");
}

/** Map a Graph HTTP error to a plain code (EM-06, EM-22, EM-72, EM-73). */
export function classifyGraphError(status: number, body: unknown): MailErrorCode {
  const t = errorText(body);
  if (status === 401 || /InvalidAuthenticationToken/i.test(t)) return "needs_sign_in";
  if (status === 429 || /ApplicationThrottled|TooManyRequests/i.test(t)) return "rate_limited";
  if (status === 410 || /SyncStateNotFound|SyncStateInvalid/i.test(t)) return "not_found";
  if (status === 403) {
    // ErrorSendAsDenied: this message was refused by policy; nothing was sent (EM-06).
    if (/ErrorSendAsDenied|ErrorMessageSubmissionBlocked|ErrorQuotaExceeded/i.test(t)) return "bad_request";
    if (/Authorization_RequestDenied|MailboxNotEnabledForRESTAPI|AccessDeniedByPolicy|ConditionalAccess/i.test(t)) return "admin_blocked";
    return "scope_missing";
  }
  if (status === 404) return "not_found";
  if (status >= 500) return "server_error";
  return "bad_request";
}

const ISO = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

/** ISO 8601 UTC for an instant, without constructing a Date (CC-25). */
export function isoUtc(ms: number): string {
  const p = Object.fromEntries(ISO.formatToParts(ms).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`;
}

/** base64url (Gmail's raw form) to standard base64 (Graph's MIME body). */
export function base64UrlToBase64(raw: string): string {
  const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
  return b64 + "===".slice((b64.length + 3) % 4);
}

/** Only links on Graph's own API base are ever followed with the token. */
function isGraphLink(u: unknown): u is string {
  if (typeof u !== "string" || !u.startsWith(GRAPH_API_BASE)) return false;
  try {
    const p = new URL(u);
    return p.protocol === "https:" && p.origin === GRAPH_ORIGIN;
  } catch {
    return false;
  }
}

interface GraphMessage {
  id?: string;
  conversationId?: string;
  internetMessageId?: string;
  subject?: string;
  from?: { emailAddress?: { address?: string; name?: string } };
  receivedDateTime?: string;
  sentDateTime?: string;
  internetMessageHeaders?: { name?: string; value?: string }[];
  body?: { contentType?: string; content?: string };
  bodyPreview?: string;
  "@removed"?: unknown;
}

function headersOf(m: GraphMessage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of m.internetMessageHeaders ?? []) if (h?.name) out[h.name.toLowerCase()] = String(h.value ?? "");
  const from = m.from?.emailAddress?.address;
  if (!out.from && from) out.from = from;
  if (!out.subject && m.subject) out.subject = m.subject;
  if (!out["message-id"] && m.internetMessageId) out["message-id"] = m.internetMessageId;
  return out;
}

function textOf(m: GraphMessage): string {
  const b = m.body;
  if (!b?.content) return m.bodyPreview ?? "";
  if ((b.contentType ?? "text").toLowerCase() === "text") return b.content;
  // An HTML body is reduced to text by tags only; it is untrusted and goes to the quarantine.
  return b.content.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function toMailMessage(m: GraphMessage, folder: OutlookFolder): MailMessage {
  const when = Date.parse(m.receivedDateTime ?? m.sentDateTime ?? "");
  return {
    id: String(m.id ?? ""),
    threadId: String(m.conversationId ?? ""),
    labelIds: [folder === "junkemail" ? "SPAM" : "INBOX"],
    internalDateMs: Number.isFinite(when) ? when : 0,
    headers: headersOf(m),
    snippet: m.bodyPreview ?? "",
    bodyText: textOf(m),
  };
}

export class OutlookAdapter implements MailAdapter {
  readonly provider = "outlook" as const;
  private readonly o: OutlookAdapterOptions;

  constructor(o: OutlookAdapterOptions) {
    this.o = o;
  }

  private async call<T>(method: "GET" | "POST", url: string, body: string | undefined, map: (b: unknown) => T): Promise<MailResult<T>> {
    if (!isGraphLink(url)) return { ok: false, code: "bad_request", message: MESSAGES.bad_request };
    const token = this.o.getToken();
    if (!token) return { ok: false, code: "needs_sign_in", message: MESSAGES.needs_sign_in };
    if (this.o.nowMs() >= token.expiresAtMs) return { ok: false, code: "token_expired", message: MESSAGES.token_expired };
    const headers: Record<string, string> = { authorization: `Bearer ${token.accessToken}` };
    if (body !== undefined) headers["content-type"] = "text/plain";
    let res: OutlookHttpResponse;
    try {
      res = await this.o.transport({ method, url, headers, ...(body !== undefined ? { body } : {}) });
    } catch {
      return { ok: false, code: "network", message: MESSAGES.network };
    }
    if (res.status >= 200 && res.status < 300) return { ok: true, data: map(res.body) };
    const code = classifyGraphError(res.status, res.body);
    const ra = Number(res.headers?.["retry-after"] ?? res.headers?.["Retry-After"]);
    return { ok: false, code, message: MESSAGES[code], status: res.status, ...(Number.isFinite(ra) && ra > 0 ? { retryAfterMs: ra * 1000 } : {}) };
  }

  /** A cheap read (one Inbox message id) that proves the token still works (EM-22). */
  async getProfile(): Promise<MailResult<{ emailAddress: string; historyId: string }>> {
    const r = await this.call("GET", `${GRAPH_API_BASE}me/mailFolders/inbox/messages?$top=1&$select=id`, undefined, () => null);
    if (!r.ok) return r;
    return { ok: true, data: { emailAddress: (this.o.getToken()?.email ?? "").toLowerCase(), historyId: "" } };
  }

  /**
   * Send one message: the base64url RFC 5322 text from mime.ts, posted as base64 MIME. Graph
   * answers 202 with no body, so the ids are "" and the Sent Items proof fills them in.
   */
  async sendRaw(raw: string, _threadId?: string | null): Promise<MailResult<MessageRef>> {
    return this.call("POST", `${GRAPH_API_BASE}me/sendMail`, base64UrlToBase64(raw), () => ({ id: "", threadId: "" }));
  }

  /** Find our message in recent Sent Items by its X-GTM-Id (our Message-ID), or by Message-ID. */
  async findSentByMessageId(messageId: string): Promise<MailResult<MessageRef | null>> {
    const want = messageId.trim();
    let url: string | undefined = `${GRAPH_API_BASE}me/mailFolders/sentitems/messages?$top=${SENT_PAGE}&$select=id,conversationId,internetMessageId,internetMessageHeaders,sentDateTime&$orderby=sentDateTime desc`;
    for (let page = 0; page < SENT_MAX_PAGES && url; page++) {
      const r: MailResult<{ value?: GraphMessage[]; "@odata.nextLink"?: string }> = await this.call("GET", url, undefined, (b) => (b ?? {}) as { value?: GraphMessage[]; "@odata.nextLink"?: string });
      if (!r.ok) return r;
      for (const m of r.data.value ?? []) {
        const h = headersOf(m);
        if ((h["x-gtm-id"] ?? "").trim() === want || (m.internetMessageId ?? "").trim() === want) {
          return { ok: true, data: { id: String(m.id ?? ""), threadId: String(m.conversationId ?? "") } };
        }
      }
      const next: unknown = r.data["@odata.nextLink"];
      url = isGraphLink(next) ? next : undefined;
    }
    return { ok: true, data: null };
  }

  /**
   * New messages in Inbox or Junk Email. With a delta link: what changed since it. Without one
   * (first check, or the link expired): a full read of the folder since `sinceMs`, which also
   * returns a fresh delta link. An expired link answers not_found (the caller re-scans, EM-73).
   */
  async listChanges(folder: OutlookFolder, deltaLink: string | null, sinceMs: number | null): Promise<MailResult<{ messages: MailMessage[]; deltaLink: string }>> {
    let url: string | undefined;
    if (deltaLink) {
      if (!isGraphLink(deltaLink)) return { ok: false, code: "not_found", message: MESSAGES.not_found };
      url = deltaLink;
    } else {
      const q = [`$select=${SELECT}`];
      if (sinceMs !== null) q.push(`$filter=receivedDateTime ge ${isoUtc(Math.max(0, sinceMs))}`);
      url = `${GRAPH_API_BASE}me/mailFolders/${folder}/messages/delta?${q.join("&")}`;
    }
    const messages: MailMessage[] = [];
    for (let page = 0; page < DELTA_MAX_PAGES && url; page++) {
      const r: MailResult<{ value?: GraphMessage[]; "@odata.nextLink"?: string; "@odata.deltaLink"?: string }> = await this.call("GET", url, undefined, (b) => (b ?? {}) as { value?: GraphMessage[] });
      if (!r.ok) return r;
      for (const m of r.data.value ?? []) {
        if (m["@removed"] || !m.id) continue;
        const msg = toMailMessage(m, folder);
        if (sinceMs !== null && !deltaLink && msg.internalDateMs && msg.internalDateMs < sinceMs) continue;
        messages.push(msg);
      }
      const done: unknown = r.data["@odata.deltaLink"];
      if (isGraphLink(done)) return { ok: true, data: { messages, deltaLink: done } };
      const next: unknown = r.data["@odata.nextLink"];
      url = isGraphLink(next) ? next : undefined;
    }
    return { ok: false, code: "server_error", message: "Too many new messages to check at once. We'll keep trying." };
  }
}

/**
 * The real transport: browser fetch to graph.microsoft.com with the bearer token in the header
 * (never in the URL, never logged). Throws only when there is no HTTP answer at all.
 */
export function outlookFetchTransport(fetchImpl: typeof fetch = (...a) => fetch(...a)): OutlookTransport {
  return async (req) => {
    const res = await fetchImpl(req.url, { method: req.method, headers: req.headers, cache: "no-store", ...(req.body !== undefined ? { body: req.body } : {}) });
    let body: unknown = {};
    try {
      body = await res.json();
    } catch {
      body = {};
    }
    const ra = res.headers.get("retry-after");
    return { status: res.status, body, ...(ra ? { headers: { "retry-after": ra } } : {}) };
  };
}
