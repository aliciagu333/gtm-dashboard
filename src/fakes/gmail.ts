/**
 * Fake Gmail API (browser-direct with the founder's own sign-in: send + read).
 *
 * `handle` reproduces tests/contracts/recorded/gmail.json (CC-36) and stays deterministic.
 * `FakeGmail` is a stateful mailbox with fault injection for BP-03e: it speaks the same
 * HTTP shape as https://www.googleapis.com/gmail/v1/users/me (method + path + query) through
 * a GmailTransport, so the real adapter runs unchanged against it in unit tests and e2e.
 * Faults: per-operation HTTP errors, "accept then lose the answer" (a crash or timeout after
 * Gmail accepted), Sent-search lag, an expired history checkpoint (404) and a revoked grant.
 */
export interface FakeRequest {
  op?: string;
  scenario?: string;
  [k: string]: unknown;
}

export function handle(request: FakeRequest): unknown {
  switch (request.op) {
    case "messages.send":
      if (request.scenario === "rate_limit") {
        return { error: { code: 429, message: "User-rate limit exceeded", status: "RESOURCE_EXHAUSTED" } };
      }
      return { id: "18f1", threadId: "18f1", labelIds: ["SENT"] };
    case "history.list":
      return { historyId: "1042", history: [{ id: "1041", messages: [{ id: "18f2", threadId: "18f2" }] }] };
    case "messages.list":
      return { messages: [{ id: "18f3", threadId: "18f3" }], resultSizeEstimate: 1 };
    case "labels.list":
      return { labels: [{ id: "SENT", name: "SENT", type: "system" }] };
    default:
      return { error: { code: 400, message: "unknown op", status: "INVALID_ARGUMENT" } };
  }
}

// ---------------------------------------------------------------------------------------
// Stateful fake (BP-03e)
// ---------------------------------------------------------------------------------------

/** The HTTP shape the Gmail adapter sends (mirrors src/lib/mail/gmail.ts GmailRequest). */
export interface FakeHttpRequest {
  method: "GET" | "POST";
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  accessToken: string;
}
export interface FakeHttpResponse {
  status: number;
  body: unknown;
}

export type FakeOp = "getProfile" | "messages.send" | "messages.list" | "messages.get" | "history.list" | "labels.list";

export type FakeFault =
  /** Answer with this HTTP status and body instead of doing the operation. */
  | { status: number; body?: unknown }
  /** The network fails before Gmail sees the request (nothing happens). */
  | { kind: "throw" }
  /** Gmail does the operation, then the answer is lost (timeout, crash, closed tab). */
  | { kind: "accept_then_throw" }
  /** Gmail does the operation, then answers 503 (EM-01). */
  | { kind: "accept_then_503" };

export interface FakeMessage {
  id: string;
  threadId: string;
  labelIds: string[];
  /** Lower-cased header names. */
  headers: Record<string, string>;
  body: string;
  internalDateMs: number;
  historyId: number;
  calendar?: string;
}

export interface DeliverInput {
  from: string;
  to?: string;
  subject?: string;
  body?: string;
  /** Reply into this thread; otherwise a thread is found from In-Reply-To, or a new one. */
  threadId?: string;
  inReplyTo?: string;
  folder?: "INBOX" | "SPAM";
  headers?: Record<string, string>;
  atMs?: number;
  /** An attached text/calendar part (a booking or an invitation, BP-16). */
  calendar?: string;
}

export class FakeGmailNetworkError extends Error {
  constructor(message = "network error") {
    super(message);
    this.name = "FakeGmailNetworkError";
  }
}

function b64urlDecodeToString(s: string): string {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function b64urlEncodeString(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Parse an RFC 5322 message into lower-cased headers and a body (unfolds continuation lines). */
export function parseRfc822(text: string): { headers: Record<string, string>; body: string } {
  const sep = text.indexOf("\r\n\r\n") >= 0 ? "\r\n\r\n" : "\n\n";
  const cut = text.indexOf(sep);
  const head = cut >= 0 ? text.slice(0, cut) : text;
  const body = cut >= 0 ? text.slice(cut + sep.length) : "";
  const headers: Record<string, string> = {};
  let last = "";
  for (const line of head.split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && last) {
      headers[last] += " " + line.trim();
      continue;
    }
    const i = line.indexOf(":");
    if (i <= 0) continue;
    last = line.slice(0, i).trim().toLowerCase();
    headers[last] = line.slice(i + 1).trim();
  }
  return { headers, body };
}

function addrOnly(v: string | undefined): string {
  if (!v) return "";
  const m = /<([^>]+)>/.exec(v);
  return (m ? m[1] : v).trim().toLowerCase();
}

export interface FakeGmailState {
  messages: FakeMessage[];
  labels: FakeGmail["labels"];
  historyId: number;
  sentSearchLag: number;
  faults: Array<[string, FakeFault[]]>;
  revoked: boolean;
  historyFloor: number;
  seq: number;
  threadSeq: number;
  acceptedSends: number;
}

export class FakeGmail {
  readonly address: string;
  messages: FakeMessage[] = [];
  labels: { id: string; name: string; type: "system" | "user"; labelListVisibility?: string }[] = [
    { id: "INBOX", name: "INBOX", type: "system" },
    { id: "SPAM", name: "SPAM", type: "system" },
    { id: "SENT", name: "SENT", type: "system" },
    { id: "IMPORTANT", name: "IMPORTANT", type: "system" },
  ];
  historyId = 1000;
  /** Every request the fake received, in order. */
  calls: { op: FakeOp | "drafts" | "unknown"; method: string; path: string; query: Record<string, string> }[] = [];
  /** rfc822msgid searches that miss before the message becomes findable (EM-70). */
  sentSearchLag = 0;
  private faults = new Map<string, FakeFault[]>();
  private revoked = false;
  private historyFloor = 0;
  private seq = 0;
  private threadSeq = 0;
  private acceptedSends = 0;
  private readonly clock: () => number;

  constructor(opts: { address: string; nowMs?: () => number }) {
    this.address = opts.address.toLowerCase();
    this.clock = opts.nowMs ?? (() => 1_765_000_000_000);
  }

  /** Everything this fake holds, as plain JSON (BP-13b drills keep "Gmail" across a reload or a
   * purged browser, as the real mailbox would be). */
  snapshot(): FakeGmailState {
    return {
      messages: this.messages,
      labels: this.labels,
      historyId: this.historyId,
      sentSearchLag: this.sentSearchLag,
      faults: [...this.faults.entries()],
      revoked: this.revoked,
      historyFloor: this.historyFloor,
      seq: this.seq,
      threadSeq: this.threadSeq,
      acceptedSends: this.acceptedSends,
    };
  }

  /** Put back a snapshot taken by snapshot(). */
  load(state: FakeGmailState): void {
    this.messages = state.messages;
    this.labels = state.labels;
    this.historyId = state.historyId;
    this.sentSearchLag = state.sentSearchLag;
    this.faults = new Map(state.faults);
    this.revoked = state.revoked;
    this.historyFloor = state.historyFloor;
    this.seq = state.seq;
    this.threadSeq = state.threadSeq;
    this.acceptedSends = state.acceptedSends;
  }

  /** Number of messages Gmail accepted through messages.send. */
  sendCount(): number {
    return this.acceptedSends;
  }

  /** Number of requests made for one operation. */
  callCount(op: FakeOp): number {
    return this.calls.filter((c) => c.op === op).length;
  }

  /** Inject a fault for the next `times` calls of `op`. */
  failNext(op: FakeOp, fault: FakeFault, times = 1): void {
    const list = this.faults.get(op) ?? [];
    for (let i = 0; i < times; i++) list.push(fault);
    this.faults.set(op, list);
  }

  /** Every call from now on answers 401 invalid_grant (password change, revoked access). */
  revoke(): void {
    this.revoked = true;
  }

  /** Any history.list starting before the current historyId now answers 404 (EM-73). */
  expireHistory(): void {
    this.historyFloor = this.historyId;
  }

  private nextId(): string {
    this.seq += 1;
    return `m${(0x18f00 + this.seq).toString(16)}`;
  }

  private newThread(): string {
    this.threadSeq += 1;
    return `t${(0x28f00 + this.threadSeq).toString(16)}`;
  }

  private threadFor(inReplyTo: string | undefined): string | null {
    if (!inReplyTo) return null;
    const target = inReplyTo.trim();
    const hit = this.messages.find((m) => m.headers["message-id"] === target);
    return hit ? hit.threadId : null;
  }

  private store(m: Omit<FakeMessage, "id" | "historyId">): FakeMessage {
    this.historyId += 1;
    const msg: FakeMessage = { ...m, id: this.nextId(), historyId: this.historyId };
    this.messages.push(msg);
    return msg;
  }

  /** A message arrives in this mailbox (a prospect's reply, an auto-reply, any mail). */
  deliver(input: DeliverInput): FakeMessage {
    const headers: Record<string, string> = {
      from: input.from,
      to: input.to ?? this.address,
      subject: input.subject ?? "Re: hello",
      "message-id": `<reply.${this.seq + 1}@mail.example.com>`,
    };
    if (input.inReplyTo) {
      headers["in-reply-to"] = input.inReplyTo;
      headers.references = input.inReplyTo;
    }
    for (const [k, v] of Object.entries(input.headers ?? {})) headers[k.toLowerCase()] = v;
    const threadId = input.threadId ?? this.threadFor(input.inReplyTo) ?? this.newThread();
    return this.store({
      threadId,
      labelIds: [input.folder ?? "INBOX", "UNREAD"],
      headers,
      body: input.body ?? "Thanks, tell me more.",
      internalDateMs: input.atMs ?? this.clock(),
      ...(input.calendar ? { calendar: input.calendar } : {}),
    });
  }

  /** Put a message straight into Sent (a message sent earlier, e.g. by another device). */
  putSent(raw: string): FakeMessage {
    const { headers, body } = parseRfc822(b64urlDecodeToString(raw));
    const threadId = this.threadFor(headers["in-reply-to"]) ?? this.newThread();
    return this.store({ threadId, labelIds: ["SENT"], headers, body, internalDateMs: this.clock() });
  }

  addLabel(name: string, opts: { hidden?: boolean } = {}): string {
    const existing = this.labels.find((l) => l.name === name);
    if (existing) return existing.id;
    const id = `Label_${this.labels.length + 1}`;
    this.labels.push({ id, name, type: "user", ...(opts.hidden ? { labelListVisibility: "labelHide" } : {}) });
    return id;
  }

  renameLabel(oldName: string, newName: string): void {
    const l = this.labels.find((x) => x.name === oldName);
    if (l) l.name = newName;
  }

  applyLabel(messageId: string, labelName: string): void {
    const id = this.addLabel(labelName);
    const m = this.messages.find((x) => x.id === messageId);
    if (m && !m.labelIds.includes(id)) m.labelIds.push(id);
  }

  private opOf(req: FakeHttpRequest): FakeOp | "drafts" | "unknown" {
    const p = req.path.replace(/^\/+/, "");
    if (/(^|\/)drafts(\/|$)/.test(p)) return "drafts";
    if (req.method === "GET" && p === "profile") return "getProfile";
    if (req.method === "POST" && p === "messages/send") return "messages.send";
    if (req.method === "GET" && p === "messages") return "messages.list";
    if (req.method === "GET" && /^messages\/[^/]+$/.test(p)) return "messages.get";
    if (req.method === "GET" && p === "history") return "history.list";
    if (req.method === "GET" && p === "labels") return "labels.list";
    return "unknown";
  }

  /** The transport the real Gmail adapter calls (same contract as the fetch transport). */
  transport(): (req: FakeHttpRequest) => Promise<FakeHttpResponse> {
    return async (req) => this.request(req);
  }

  async request(req: FakeHttpRequest): Promise<FakeHttpResponse> {
    const op = this.opOf(req);
    this.calls.push({ op, method: req.method, path: req.path, query: { ...(req.query ?? {}) } });
    if (op === "drafts" || op === "unknown") {
      return { status: 400, body: { error: { code: 400, message: "not supported", status: "INVALID_ARGUMENT" } } };
    }
    if (this.revoked) {
      return {
        status: 401,
        body: { error: { code: 401, message: "Invalid Credentials", status: "UNAUTHENTICATED", errors: [{ reason: "authError" }] } },
      };
    }
    const queue = this.faults.get(op);
    const fault = queue && queue.length ? queue.shift() : undefined;
    if (fault) {
      if ("status" in fault) {
        return { status: fault.status, body: fault.body ?? { error: { code: fault.status, message: "injected" } } };
      }
      if (fault.kind === "throw") throw new FakeGmailNetworkError();
      this.perform(op, req); // Gmail did the work; the caller never hears about it
      if (fault.kind === "accept_then_503") {
        return { status: 503, body: { error: { code: 503, message: "Backend Error", status: "UNAVAILABLE" } } };
      }
      throw new FakeGmailNetworkError("connection lost after Gmail accepted");
    }
    return this.perform(op, req);
  }

  private perform(op: FakeOp, req: FakeHttpRequest): FakeHttpResponse {
    const q = req.query ?? {};
    switch (op) {
      case "getProfile":
        return {
          status: 200,
          body: { emailAddress: this.address, messagesTotal: this.messages.length, threadsTotal: this.threadSeq, historyId: String(this.historyId) },
        };
      case "messages.send": {
        const raw = String((req.body as { raw?: string } | undefined)?.raw ?? "");
        const msg = this.putSent(raw);
        this.acceptedSends += 1;
        return { status: 200, body: { id: msg.id, threadId: msg.threadId, labelIds: ["SENT"] } };
      }
      case "messages.list": {
        const found = this.search(q.q ?? "", q.labelIds);
        const max = Number(q.maxResults ?? 100);
        const list = found.slice(0, max).map((m) => ({ id: m.id, threadId: m.threadId }));
        return { status: 200, body: list.length ? { messages: list, resultSizeEstimate: list.length } : { resultSizeEstimate: 0 } };
      }
      case "messages.get": {
        const id = req.path.split("/").pop() ?? "";
        const m = this.messages.find((x) => x.id === id);
        if (!m) return { status: 404, body: { error: { code: 404, message: "Requested entity was not found.", status: "NOT_FOUND" } } };
        const headers = Object.entries(m.headers).map(([name, value]) => ({ name, value }));
        let payload: Record<string, unknown> = { mimeType: "text/plain", headers };
        if ((q.format ?? "full") === "full") payload.body = { size: m.body.length, data: b64urlEncodeString(m.body) };
        if (m.calendar && (q.format ?? "full") === "full") {
          payload = {
            mimeType: "multipart/mixed",
            headers,
            parts: [
              { mimeType: "text/plain", body: { size: m.body.length, data: b64urlEncodeString(m.body) } },
              { mimeType: "text/calendar", filename: "invite.ics", body: { size: m.calendar.length, data: b64urlEncodeString(m.calendar) } },
            ],
          };
        }
        return {
          status: 200,
          body: { id: m.id, threadId: m.threadId, labelIds: [...m.labelIds], snippet: m.body.slice(0, 100), internalDate: String(m.internalDateMs), historyId: String(m.historyId), payload },
        };
      }
      case "history.list": {
        const start = Number(q.startHistoryId ?? 0);
        if (!Number.isFinite(start) || start < this.historyFloor) {
          return { status: 404, body: { error: { code: 404, message: "Requested entity was not found.", status: "NOT_FOUND" } } };
        }
        const added = this.messages.filter((m) => m.historyId > start && (!q.labelId || m.labelIds.includes(q.labelId)));
        const history = added.map((m) => ({
          id: String(m.historyId),
          messages: [{ id: m.id, threadId: m.threadId }],
          messagesAdded: [{ message: { id: m.id, threadId: m.threadId, labelIds: [...m.labelIds] } }],
        }));
        return { status: 200, body: history.length ? { historyId: String(this.historyId), history } : { historyId: String(this.historyId) } };
      }
      case "labels.list":
        return { status: 200, body: { labels: this.labels.map((l) => ({ ...l })) } };
    }
  }

  /** A small Gmail search: in:inbox / in:spam / in:sent (OR-able), after:<epoch s>, rfc822msgid:<id>. */
  private search(q: string, labelIds?: string): FakeMessage[] {
    const text = q.replace(/[{}()]/g, " ");
    const folders = [...text.matchAll(/\bin:(inbox|spam|sent)\b/gi)].map((m) => m[1].toUpperCase());
    const after = /\bafter:(\d+)/.exec(text);
    const msgid = /\brfc822msgid:(\S+)/i.exec(text);
    const from = /\bfrom:(\S+)/i.exec(text);
    let list = this.messages.slice();
    if (labelIds) list = list.filter((m) => m.labelIds.includes(labelIds));
    if (folders.length) list = list.filter((m) => m.labelIds.some((l) => folders.includes(l)));
    else if (!labelIds) list = list.filter((m) => !m.labelIds.includes("SPAM")); // Gmail hides Spam unless asked
    if (after) list = list.filter((m) => m.internalDateMs >= Number(after[1]) * 1000);
    if (from) list = list.filter((m) => addrOnly(m.headers.from) === from[1].toLowerCase());
    if (msgid) {
      const want = msgid[1].replace(/^<|>$/g, "");
      if (this.sentSearchLag > 0) {
        this.sentSearchLag -= 1;
        return [];
      }
      list = list.filter((m) => (m.headers["message-id"] ?? "").replace(/^<|>$/g, "") === want);
    }
    return list.sort((a, b) => b.internalDateMs - a.internalDateMs);
  }

  /** Messages Gmail holds in Sent whose Message-ID matches (for test assertions). */
  sentWithMessageId(messageId: string): FakeMessage[] {
    return this.messages.filter((m) => m.labelIds.includes("SENT") && m.headers["message-id"] === messageId);
  }
}
