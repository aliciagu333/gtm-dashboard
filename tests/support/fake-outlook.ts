// BP-26 test support (tests-ahead draft): a fake Outlook mailbox behind Microsoft Graph, and a
// fake MSAL.js public client, for every Outlook test (D592, D593: the live spike on a real
// Outlook.com mailbox is Alicia's non-blocking step, so everything is built and tested here).
// Modelled on the fake Gmail (src/fakes/gmail.ts, BP-03e's tests/support/mail.ts): deterministic,
// offline, no Date construction (CC-25), with fault injection.
//
// What it reproduces from Graph's documented behaviour (D592):
//   - POST /me/sendMail with a base64 MIME body (Content-Type text/plain) answers 202 with no
//     body; Exchange assigns its own Internet Message-ID (rewriteMessageId, on by default) and keeps
//     only `x-` custom headers, at most 5 (more is a 400).
//   - Sent Items, Inbox and Junk Email are folders; Sent Items can't be filtered by a custom header,
//     so the adapter reads recent Sent Items with internetMessageHeaders and scans them.
//   - Replies come by delta query per folder (/messages/delta → @odata.deltaLink); an expired
//     delta link answers 410 SyncStateNotFound, and a full scan uses $filter=receivedDateTime ge.
//   - A revoked grant answers 401 everywhere; throttling answers 429 with Retry-After.
// Only hosts graph.microsoft.com (API) and login.microsoftonline.com (sign-in) exist here.

export const GRAPH_HOST = "graph.microsoft.com";
export const LOGIN_HOST = "login.microsoftonline.com";
/** Recognisable test-only token (never a real credential; SEC-52 scans look for it). */
export const OUTLOOK_TEST_TOKEN = "EwB4A8l6BAAUTESTONLY-outlook-access-token";

export type OutlookFolder = "inbox" | "junkemail" | "sentitems";

export interface GraphRequest {
  method: string;
  /** Absolute URL, e.g. https://graph.microsoft.com/v1.0/me/sendMail */
  url: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface GraphResponse {
  status: number;
  headers?: Record<string, string>;
  body?: unknown;
}

export interface StoredMessage {
  id: string;
  conversationId: string;
  internetMessageId: string;
  subject: string;
  from: string;
  to: string[];
  receivedMs: number;
  /** Header names as sent; read case-insensitively through header(). */
  headers: Array<{ name: string; value: string }>;
  body: string;
  folder: OutlookFolder;
}

export type OutlookFault =
  /** sendMail is accepted and stored, but the caller sees a network failure (tab closes / timeout). */
  | "accept_then_drop"
  /** sendMail answers 403 ErrorSendAsDenied (domain or tenant policy); nothing is sent. */
  | "policy_403"
  /** Every call answers 401 (grant revoked or password changed). */
  | "revoked"
  /** Every read answers 429 with Retry-After: 30 until cleared. */
  | "throttle"
  /** Every read answers 503 until cleared (a check that keeps failing). */
  | "down"
  /** Stored delta links answer 410 SyncStateNotFound. */
  | "delta_expired";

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
/** ISO 8601 UTC without constructing a Date (CC-25). */
export function isoUtc(ms: number): string {
  const p = Object.fromEntries(ISO.formatToParts(ms).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`;
}

const b64decode = (s: string) => Buffer.from(s, "base64").toString("utf8");

/** Parse a MIME message's header block (unfolded) and body. */
export function parseMime(mime: string): { headers: Array<{ name: string; value: string }>; body: string } {
  const split = mime.search(/\r?\n\r?\n/);
  const head = split === -1 ? mime : mime.slice(0, split);
  const body = split === -1 ? "" : mime.slice(split).replace(/^\r?\n\r?\n/, "");
  const headers: Array<{ name: string; value: string }> = [];
  for (const line of head.split(/\r?\n/)) {
    if (/^[ \t]/.exec(line) && headers.length) headers[headers.length - 1].value += " " + line.trim();
    else {
      const i = line.indexOf(":");
      if (i > 0) headers.push({ name: line.slice(0, i).trim(), value: line.slice(i + 1).trim() });
    }
  }
  return { headers, body };
}

export function header(m: { headers: Array<{ name: string; value: string }> }, name: string): string | undefined {
  return m.headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value;
}

const addressOf = (v: string | undefined) => (v ?? "").match(/<([^>]+)>/)?.[1] ?? (v ?? "").trim();

export interface FakeOutlookOptions {
  /** The connected mailbox address. */
  address?: string;
  /** The test clock (shared with the rig). */
  nowMs: () => number;
  /** Exchange replaces the client's Message-ID (D592 assumes it may); default true. */
  rewriteMessageId?: boolean;
}

/**
 * A fake Outlook mailbox behind Graph. `transport` is what the app's Outlook adapter is given in
 * tests (the same seam as GmailAdapter's transport); `requests` records every call for assertions
 * (host, method, path).
 */
export class FakeOutlook {
  readonly address: string;
  readonly requests: Array<{ method: string; host: string; path: string; search: string }> = [];
  private readonly nowMs: () => number;
  private rewrite: boolean;
  private readonly messages: StoredMessage[] = [];
  private seq = 0;
  private faults = new Set<OutlookFault>();
  /** Reads of Sent Items still to answer without the newest message (Sent search lag, EM-70). */
  private sentLag = 0;
  /** Delta cursors: token → { folder, seen ids }. */
  private readonly deltas = new Map<string, { folder: OutlookFolder; seen: Set<string> }>();
  private sendMailCount = 0;

  constructor(opts: FakeOutlookOptions) {
    this.address = (opts.address ?? "founder@outlook.example").toLowerCase();
    this.nowMs = opts.nowMs;
    this.rewrite = opts.rewriteMessageId ?? true;
  }

  // ---------------------------------------------------------------- fault injection
  fault(f: OutlookFault): void {
    this.faults.add(f);
  }
  clear(f?: OutlookFault): void {
    if (f) this.faults.delete(f);
    else this.faults.clear();
  }
  /** The next `n` Sent Items reads miss the newest sent message (found on read n + 1). */
  lagSentSearch(n: number): void {
    this.sentLag = n;
  }
  keepMessageIds(): void {
    this.rewrite = false;
  }

  // ---------------------------------------------------------------- inspection
  /** Calls the app made to /me/sendMail (accepted or not). */
  sendMailCalls(): number {
    return this.sendMailCount;
  }
  /** Messages that really left the mailbox (in Sent Items), oldest first. */
  sent(): StoredMessage[] {
    return this.messages.filter((m) => m.folder === "sentitems");
  }
  sentWithGtmId(gtmId: string): StoredMessage[] {
    return this.sent().filter((m) => header(m, "X-GTM-Id") === gtmId);
  }
  /** Every request went only to Graph (login is MSAL's popup, never the adapter). */
  hosts(): string[] {
    return [...new Set(this.requests.map((r) => r.host))];
  }

  // ---------------------------------------------------------------- world events
  /** A message the founder sent earlier (e.g. a send that already left before a crash). */
  putInSent(m: { to: string; subject: string; gtmId: string; messageId?: string; body?: string }): StoredMessage {
    return this.store({
      folder: "sentitems",
      from: this.address,
      to: [m.to],
      subject: m.subject,
      body: m.body ?? "",
      headers: [
        { name: "Message-ID", value: m.messageId ?? `<${this.nextId("exch")}@outlook.example>` },
        { name: "X-GTM-Id", value: m.gtmId },
      ],
    });
  }

  /**
   * A message arriving in Inbox or Junk Email. `replyTo` threads it onto one of our sent messages
   * the way a real reply does: same conversationId, In-Reply-To = the Message-ID the prospect
   * received (Exchange's, if it rewrote ours).
   */
  deliver(m: {
    from: string;
    subject: string;
    body: string;
    folder?: "inbox" | "junkemail";
    replyTo?: StoredMessage;
    autoSubmitted?: boolean;
  }): StoredMessage {
    const headers: Array<{ name: string; value: string }> = [{ name: "Message-ID", value: `<${this.nextId("in")}@prospect.example>` }];
    if (m.replyTo) {
      headers.push({ name: "In-Reply-To", value: m.replyTo.internetMessageId }, { name: "References", value: m.replyTo.internetMessageId });
    }
    if (m.autoSubmitted) headers.push({ name: "Auto-Submitted", value: "auto-replied" });
    return this.store({
      folder: m.folder ?? "inbox",
      from: m.from,
      to: [this.address],
      subject: m.subject,
      body: m.body,
      headers,
      conversationId: m.replyTo?.conversationId,
    });
  }

  // ---------------------------------------------------------------- Graph transport
  transport = async (req: GraphRequest): Promise<GraphResponse> => {
    const u = new URL(req.url);
    this.requests.push({ method: req.method.toUpperCase(), host: u.host, path: u.pathname, search: u.search });
    if (u.host !== GRAPH_HOST) return { status: 400, body: { error: { code: "BadRequest", message: "not graph" } } };
    if (this.faults.has("revoked")) {
      return { status: 401, body: { error: { code: "InvalidAuthenticationToken", message: "Access token has expired or is not yet valid." } } };
    }
    const auth = req.headers?.authorization ?? req.headers?.Authorization;
    if (auth !== `Bearer ${OUTLOOK_TEST_TOKEN}`) {
      return { status: 401, body: { error: { code: "InvalidAuthenticationToken", message: "Access token is empty." } } };
    }
    const method = req.method.toUpperCase();
    const p = u.pathname.replace(/^\/v1\.0\//, "/").toLowerCase();

    if (method === "POST" && p === "/me/sendmail") return this.sendMail(req);
    if (method !== "GET") {
      // Anything else (drafts, createReply, PATCH, DELETE, mailboxSettings) needs more than Mail.Send + Mail.Read.
      return { status: 403, body: { error: { code: "ErrorAccessDenied", message: "Access is denied. Check credentials and try again." } } };
    }
    if (this.faults.has("throttle")) {
      return { status: 429, headers: { "retry-after": "30" }, body: { error: { code: "ApplicationThrottled", message: "Too many requests" } } };
    }
    if (this.faults.has("down")) return { status: 503, body: { error: { code: "ServiceNotAvailable", message: "Service unavailable" } } };

    const folder = this.folderOf(p);
    if (!folder) return { status: 404, body: { error: { code: "ErrorItemNotFound", message: "not found" } } };
    if (p.endsWith("/messages/delta")) return this.delta(folder, u);
    if (p.endsWith("/messages")) return this.list(folder, u);
    return { status: 404, body: { error: { code: "ErrorItemNotFound", message: "not found" } } };
  };

  private sendMail(req: GraphRequest): GraphResponse {
    this.sendMailCount++;
    if (this.faults.has("policy_403")) {
      return { status: 403, body: { error: { code: "ErrorSendAsDenied", message: "The user account which was used to submit this request does not have the right to send mail on behalf of the specified sending account." } } };
    }
    const ct = (req.headers?.["content-type"] ?? req.headers?.["Content-Type"] ?? "").toLowerCase();
    if (!ct.startsWith("text/plain") || typeof req.body !== "string") {
      return { status: 400, body: { error: { code: "ErrorMimeContentInvalidBase64String", message: "Invalid base64 string for MIME content." } } };
    }
    const mime = parseMime(b64decode(req.body));
    const custom = mime.headers.filter((h) => !/^(from|to|cc|bcc|subject|date|message-id|in-reply-to|references|mime-version|content-type|content-transfer-encoding|reply-to|list-unsubscribe|list-unsubscribe-post)$/i.exec(h.name));
    if (custom.some((h) => !/^x-/i.exec(h.name))) {
      return { status: 400, body: { error: { code: "InvalidInternetMessageHeader", message: "The internet message header name should start with 'x-' or 'X-'." } } };
    }
    if (custom.length > 5) {
      return { status: 400, body: { error: { code: "InvalidInternetMessageHeaderCollection", message: "Maximum number of headers in one message should be less than or equal to 5." } } };
    }
    const headers = mime.headers.map((h) =>
      this.rewrite && h.name.toLowerCase() === "message-id" ? { name: h.name, value: `<${this.nextId("exch")}@namprd00.prod.outlook.com>` } : h,
    );
    if (!headers.some((h) => h.name.toLowerCase() === "message-id")) headers.push({ name: "Message-ID", value: `<${this.nextId("exch")}@namprd00.prod.outlook.com>` });
    this.store({
      folder: "sentitems",
      from: addressOf(header(mime, "From")) || this.address,
      to: (header(mime, "To") ?? "").split(",").map(addressOf).filter(Boolean),
      subject: header(mime, "Subject") ?? "",
      body: mime.body,
      headers,
    });
    if (this.faults.has("accept_then_drop")) {
      this.faults.delete("accept_then_drop");
      throw new TypeError("Failed to fetch");
    }
    return { status: 202 };
  }

  private folderOf(p: string): OutlookFolder | null {
    // Both Graph spellings: /me/mailFolders/inbox/... and /me/mailFolders('inbox')/... (the form
    // this fake's own @odata.deltaLink uses).
    const m = /^\/me\/mailfolders(?:\/(inbox|junkemail|sentitems)|\('(inbox|junkemail|sentitems)'\))\/messages(?:\/delta)?$/.exec(p);
    return ((m?.[1] ?? m?.[2]) as OutlookFolder | undefined) ?? null;
  }

  private list(folder: OutlookFolder, u: URL): GraphResponse {
    let rows = this.messages.filter((m) => m.folder === folder);
    if (folder === "sentitems" && this.sentLag > 0) {
      this.sentLag--;
      rows = rows.slice(0, -1);
    }
    const filter = u.searchParams.get("$filter") ?? "";
    const ge = /receivedDateTime ge ([0-9T:\-.Z]+)/i.exec(filter);
    if (ge) {
      const since = Date.parse(ge[1]);
      rows = rows.filter((m) => m.receivedMs >= since);
    }
    rows = [...rows].sort((a, b) => b.receivedMs - a.receivedMs);
    const top = Number(u.searchParams.get("$top") ?? "50");
    return { status: 200, body: { value: rows.slice(0, top).map((m) => this.toGraph(m)) } };
  }

  private delta(folder: OutlookFolder, u: URL): GraphResponse {
    if (folder === "sentitems") return { status: 400, body: { error: { code: "BadRequest", message: "delta not used for Sent Items here" } } };
    const token = u.searchParams.get("$deltatoken");
    let cursor: { folder: OutlookFolder; seen: Set<string> };
    if (token) {
      const c = this.deltas.get(token);
      if (!c || c.folder !== folder || this.faults.has("delta_expired")) {
        return { status: 410, body: { error: { code: "SyncStateNotFound", message: "The sync state generation is not found or has expired." } } };
      }
      cursor = c;
    } else {
      cursor = { folder, seen: new Set() };
    }
    const fresh = this.messages.filter((m) => m.folder === folder && !cursor.seen.has(m.id));
    const seen = new Set([...cursor.seen, ...fresh.map((m) => m.id)]);
    const next = this.nextId("delta");
    this.deltas.set(next, { folder, seen });
    return {
      status: 200,
      body: {
        value: fresh.map((m) => this.toGraph(m)),
        "@odata.deltaLink": `https://${GRAPH_HOST}/v1.0/me/mailFolders('${folder}')/messages/delta?$deltatoken=${next}`,
      },
    };
  }

  private toGraph(m: StoredMessage) {
    const iso = isoUtc(m.receivedMs);
    return {
      id: m.id,
      conversationId: m.conversationId,
      internetMessageId: m.internetMessageId,
      subject: m.subject,
      from: { emailAddress: { address: m.from, name: m.from } },
      toRecipients: m.to.map((address) => ({ emailAddress: { address } })),
      receivedDateTime: iso,
      sentDateTime: iso,
      internetMessageHeaders: m.headers.map((h) => ({ name: h.name, value: h.value })),
      body: { contentType: "text", content: m.body },
      bodyPreview: m.body.slice(0, 255),
      parentFolderId: m.folder,
    };
  }

  private nextId(prefix: string): string {
    return `${prefix}-${String(++this.seq).padStart(4, "0")}`;
  }

  private store(m: Omit<StoredMessage, "id" | "conversationId" | "internetMessageId" | "receivedMs"> & { conversationId?: string }): StoredMessage {
    const id = `AAMk${this.nextId("msg")}`;
    const msg: StoredMessage = {
      ...m,
      id,
      conversationId: m.conversationId ?? `AAQk${this.nextId("conv")}`,
      internetMessageId: header(m, "Message-ID") ?? `<${id}@outlook.example>`,
      receivedMs: this.nowMs(),
    };
    this.messages.push(msg);
    return msg;
  }
}

// ---------------------------------------------------------------- fake MSAL.js public client

export type MsalMode =
  | "ok"
  /** AADSTS65001: the user or an administrator has not consented. */
  | "consent_required"
  /** AADSTS90094: the tenant needs an administrator to approve the app. */
  | "admin_approval"
  /** The popup was blocked by the browser. */
  | "popup_blocked"
  /** The founder closed the popup. */
  | "cancelled";

export interface MsalRequest {
  scopes: string[];
  prompt?: string;
  account?: unknown;
}

export interface FakeAuthResult {
  accessToken: string;
  /** Duck-typed Date (no Date construction in tests, CC-25): what MSAL's expiresOn offers. */
  expiresOn: { getTime(): number };
  scopes: string[];
  account: { username: string; homeAccountId: string; tenantId: string; environment: string };
  tenantId: string;
}

export class FakeMsalError extends Error {
  constructor(
    readonly errorCode: string,
    readonly errorMessage: string,
    readonly subError = "",
  ) {
    super(`${errorCode}: ${errorMessage}`);
    this.name = errorCode === "user_cancelled" || errorCode === "popup_window_error" ? "BrowserAuthError" : "ServerError";
  }
}

/**
 * A fake of MSAL.js's PublicClientApplication surface the app uses (popup flow only; there is
 * no redirect handler, D591). Records every call and the requested scopes. Grants exactly the
 * requested scopes plus the sign-in basics MSAL adds (openid, profile, offline_access).
 */
export function fakeMsal(opts: { address?: string; mode?: MsalMode; nowMs: () => number; tenantId?: string }) {
  const address = opts.address ?? "founder@outlook.example";
  const calls: Array<{ method: string; scopes: string[] }> = [];
  let mode: MsalMode = opts.mode ?? "ok";
  const result = (scopes: string[]): FakeAuthResult => {
    const exp = opts.nowMs() + 3600_000;
    return {
      accessToken: OUTLOOK_TEST_TOKEN,
      expiresOn: { getTime: () => exp },
      scopes: [...scopes, "openid", "profile", "offline_access"],
      account: { username: address, homeAccountId: "00000000-0000-0000-0000-000000000001.9188040d-6c67-4c5b-b112-36a304b66dad", tenantId: opts.tenantId ?? "9188040d-6c67-4c5b-b112-36a304b66dad", environment: LOGIN_HOST },
      tenantId: opts.tenantId ?? "9188040d-6c67-4c5b-b112-36a304b66dad",
    };
  };
  const fail = (): never => {
    switch (mode) {
      case "consent_required":
        throw new FakeMsalError("invalid_grant", "AADSTS65001: The user or administrator has not consented to use the application.", "consent_required");
      case "admin_approval":
        throw new FakeMsalError("access_denied", "AADSTS90094: The grant requires admin permission. Need admin approval.");
      case "popup_blocked":
        throw new FakeMsalError("popup_window_error", "Error opening popup window. This can happen if you are using IE or if popups are blocked in the browser.");
      case "cancelled":
        throw new FakeMsalError("user_cancelled", "User cancelled the flow.");
      default:
        throw new Error("unreachable");
    }
  };
  const interactive = (method: string) => async (req: MsalRequest) => {
    calls.push({ method, scopes: [...req.scopes] });
    if (mode !== "ok") fail();
    return result(req.scopes);
  };
  return {
    calls,
    setMode(m: MsalMode) {
      mode = m;
    },
    initialize: async () => {},
    loginPopup: interactive("loginPopup"),
    acquireTokenPopup: interactive("acquireTokenPopup"),
    acquireTokenSilent: async (req: MsalRequest) => {
      calls.push({ method: "acquireTokenSilent", scopes: [...req.scopes] });
      if (mode !== "ok") throw new FakeMsalError("interaction_required", "AADSTS50058: A silent sign-in request was sent but no user is signed in.");
      return result(req.scopes);
    },
    loginRedirect: async () => {
      calls.push({ method: "loginRedirect", scopes: [] });
      throw new Error("redirect flow is not used (popup only, D591)");
    },
    getAllAccounts: () => (calls.some((c) => c.method !== "acquireTokenSilent") && mode === "ok" ? [result([]).account] : []),
    logoutPopup: async () => {
      calls.push({ method: "logoutPopup", scopes: [] });
    },
  };
}
export type FakeMsal = ReturnType<typeof fakeMsal>;
