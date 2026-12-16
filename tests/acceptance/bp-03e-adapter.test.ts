// BP-03e acceptance: one Gmail adapter (F-S4-02). Only the adapter calls Gmail, at
// www.googleapis.com (D163); the scopes are exactly gmail.send + gmail.readonly; no drafts-API
// call exists; granted scopes are checked on connect (EM-26); tokens never reach the database,
// the audit log, diagnostics or a backup. Also: our own Message-ID + X-GTM-Id on every email.
import { describe, it, expect, afterEach } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { snapshot } from "../support/db";
import { mailRig, count, gmailToken, ALLOWLIST, TEST_RECIPIENT, ZONE, FOUNDER, T0, type MailRig } from "../support/mail";
import { SCOPE, GMAIL_SCOPES } from "@/lib/auth/scopes";
import { GMAIL_API_BASE, GmailAdapter, gmailFetchTransport, classifyGmailError } from "@/lib/mail/gmail";
import { interpretGmailConsent, gmailConnectScopes, GMAIL_CONNECT_MESSAGES } from "@/lib/mail/consent";
import { connectMailbox } from "@/lib/mail/mailbox";
import { buildRawMessage, newMessageId, MailHeaderError } from "@/lib/mail/mime";
import { parseRfc822 } from "@/fakes/gmail";
import { queueSend, processSend } from "@/lib/send/outbox";
import { startSendSession } from "@/lib/send/session";
import { runReplyCheck } from "@/lib/mail/reply-check";
import { openMemoryDb, type Db } from "../support/db";

let rig: MailRig | null = null;
let db: Db | null = null;
afterEach(async () => {
  await rig?.db.close();
  await db?.close();
  rig = null;
  db = null;
});

function srcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) out.push(...srcFiles(p));
    else if (matches(/\.(ts|tsx|mts)$/, e)) out.push(p);
  }
  return out;
}
const SRC = path.join(ROOT, "src");
const matches = (re: RegExp, s: string): boolean => re.exec(s) !== null;
const rel = (p: string) => path.relative(SRC, p).split(path.sep).join("/");
// Product code only: the in-browser fakes reproduce Gmail for tests and are never product code.
const product = () => srcFiles(SRC).filter((f) => !rel(f).startsWith("fakes/"));

describe("BP-03e scope lint: one adapter, exact scopes, no drafts API, no tokens stored (F-S4-02)", () => {
  it("only the Gmail adapter calls Gmail", () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "only the Gmail adapter calls Gmail"
    const callers = product().filter((f) => matches(/gmail\/v1|gmail\.googleapis\.com|googleapis\.com\/gmail/, readFileSync(f, "utf8")));
    expect(callers.map(rel)).toEqual(["lib/mail/gmail.ts"]);
    expect(GMAIL_API_BASE).toBe("https://www.googleapis.com/gmail/v1/users/me");
    expect(product().some((f) => readFileSync(f, "utf8").includes("gmail.googleapis.com"))).toBe(false);
  });

  it("the scopes are exactly gmail.send and gmail.readonly", () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "the scopes are exactly gmail.send and gmail.readonly"
    expect([...GMAIL_SCOPES].sort()).toEqual([SCOPE.gmailReadonly, SCOPE.gmailSend].sort());
    expect(gmailConnectScopes().filter((s) => s.includes("gmail")).sort()).toEqual([...GMAIL_SCOPES].sort());
    const scopeLiterals = product().flatMap((f) =>
      [...readFileSync(f, "utf8").matchAll(/https:\/\/(?:www\.googleapis\.com\/auth\/[a-z.]+|mail\.google\.com\/?)/g)].map((m) => ({ f: rel(f), s: m[0] })),
    );
    // Scope URLs are spelled out in one file only, and no wider Gmail scope exists anywhere.
    expect([...new Set(scopeLiterals.map((x) => x.f))]).toEqual(["lib/auth/scopes.ts"]);
    const gmailScopes = scopeLiterals.filter((x) => matches(/gmail|mail\.google/, x.s)).map((x) => x.s);
    expect([...new Set(gmailScopes)].sort()).toEqual([SCOPE.gmailReadonly, SCOPE.gmailSend].sort());
  });

  it("no drafts-API call exists", () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "no drafts-API call exists"
    // D393: BP-07's own module folder is src/lib/drafts (D391), so import specifiers are left out
    // and a hit is "drafts" as an API path segment or method name, as Gmail's drafts API is called.
    const withoutImports = (t: string) => t.replace(/\b(?:from|import)\s*\(?\s*["'][^"'\n]*["']/g, "");
    const draftsApi = /["'`](?:[^"'`\n]*\/)?drafts(?:[/?.][^"'`\n]*)?["'`]/;
    const hits = product().filter((f) => matches(draftsApi, withoutImports(readFileSync(f, "utf8"))));
    expect(hits.map(rel)).toEqual([]);
  });

  it("log and backup scans find no tokens after connecting, checking and sending", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "log and backup scans find no tokens"
    rig = await mailRig();
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    const s = await startSendSession(rig.db, rig.ctx, {
      clicked: true,
      token: rig.token,
      lease: { deviceId: "laptop", deviceName: "laptop", heartbeatAtMs: rig.clock.now },
      deviceId: "laptop",
      nowMs: rig.clock.now,
      zone: ZONE,
      gmail: rig.gmail,
      mailboxId: rig.mailboxId,
    });
    expect(s.ok).toBe(true);
    if (!s.ok) return;
    const q = await queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: TEST_RECIPIENT, subject: "Hi", text: "Hi", sendKey: "test:tokens" }, { nowMs: rig.clock.now });
    rig.fake.failNext("messages.send", { status: 500 }); // an error path writes diagnostics too
    await processSend(rig.db, q.sendId, { gmail: rig.gmail, session: s.session, token: rig.token, appEnv: "development", allowlist: ALLOWLIST, nowMs: rig.clock.now, zone: ZONE });
    const blob = await snapshot(rig.db);
    const bytes = new TextDecoder("latin1").decode(new Uint8Array(await blob.arrayBuffer()));
    expect(bytes).not.toContain(rig.token.accessToken);
    expect(bytes).not.toContain("ya29.");
    const logs = await rig.db.query<{ t: string }>("select coalesce(string_agg(context::text, ' '), '') as t from diagnostics");
    expect(logs.rows[0].t).not.toContain("ya29.");
    expect(await count(rig.db, "select count(*)::int as n from audit_log where detail::text like '%ya29.%'")).toBe(0);
  });
});

describe("BP-03e consent: incremental, explained, and the granted scopes are checked (EM-26)", () => {
  it("a token without gmail.send is refused with the plain reason and no mailbox is connected", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "Partial scopes: \"We need send and read to stop on replies\""
    const partial = { access_token: "ya29.p", expires_in: 3599, scope: `${SCOPE.profile} ${SCOPE.driveAppData} ${SCOPE.gmailReadonly}` };
    const r = interpretGmailConsent(partial, { nowMs: T0, accountEmail: FOUNDER, expectedEmail: FOUNDER });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("scopes_missing");
      expect(r.message).toBe(GMAIL_CONNECT_MESSAGES.scopes_missing);
      expect(r.message).toMatch(/We need send and read to stop on replies/);
      expect(r.missingScopes).toEqual([SCOPE.gmailSend]);
    }
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const c = await connectMailbox(db, { role: "owner", ws, actorId: null }, { address: FOUNDER, scopesGranted: [SCOPE.gmailReadonly], nowMs: T0 });
    expect(c.ok).toBe(false);
    expect(await count(db, "select count(*)::int as n from mailboxes")).toBe(0);
  });

  it("an admin block shows the trust guide, a full grant connects the founder's own address", () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "admin block: trust guide"
    const admin = interpretGmailConsent({ error: "access_denied", error_description: "admin_policy_enforced" }, { nowMs: T0, accountEmail: FOUNDER });
    expect(admin.ok).toBe(false);
    if (!admin.ok) {
      expect(admin.code).toBe("admin_blocked");
      expect(admin.message).toMatch(/admin/i);
    }
    const full = { access_token: "ya29.f", expires_in: 3599, scope: gmailConnectScopes().join(" ") };
    const ok = interpretGmailConsent(full, { nowMs: T0, accountEmail: FOUNDER, expectedEmail: FOUNDER });
    expect(ok.ok).toBe(true);
    // GC-A7: the sending mailbox must be the signed-in founder's own Gmail.
    const other = interpretGmailConsent(full, { nowMs: T0, accountEmail: "someone@else.example", expectedEmail: FOUNDER });
    expect(other.ok).toBe(false);
  });
});

describe("BP-03e adapter calls www.googleapis.com and maps errors (D163)", () => {
  it("the fetch transport calls www.googleapis.com/gmail/v1 with the bearer token in memory only", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "base URL `https://www.googleapis.com/gmail/v1/…`"
    const seen: { url: string; auth: string | null; method: string }[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      const h = new Headers(init?.headers);
      seen.push({ url: String(url), auth: h.get("authorization"), method: init?.method ?? "GET" });
      return new Response(JSON.stringify({ emailAddress: FOUNDER, historyId: "7" }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const tok = gmailToken(T0);
    const gmail = new GmailAdapter({ transport: gmailFetchTransport(fetchImpl), getToken: () => tok, nowMs: () => T0 });
    const p = await gmail.getProfile();
    expect(p.ok).toBe(true);
    expect(seen[0].url.startsWith("https://www.googleapis.com/gmail/v1/users/me/profile")).toBe(true);
    expect(seen[0].auth).toBe(`Bearer ${tok.accessToken}`);
  });

  it("an expired token makes no Gmail call (UI-97) and errors map to plain codes", async () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "revoked/expired handling"
    let calls = 0;
    const gmail = new GmailAdapter({
      transport: async () => {
        calls++;
        return { status: 200, body: {} };
      },
      getToken: () => gmailToken(T0, { expiresAtMs: T0 - 1 }),
      nowMs: () => T0,
    });
    const r = await gmail.getProfile();
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("token_expired");
    expect(calls).toBe(0);
    expect(classifyGmailError(401, {})).toBe("needs_sign_in");
    expect(classifyGmailError(400, { error: "invalid_grant" })).toBe("needs_sign_in");
    expect(classifyGmailError(403, { error: { errors: [{ reason: "domainPolicy" }] } })).toBe("admin_blocked");
    expect(classifyGmailError(403, { error: { message: "admin_policy_enforced" } })).toBe("admin_blocked");
    expect(classifyGmailError(403, { error: { errors: [{ reason: "insufficientPermissions" }] } })).toBe("scope_missing");
    expect(classifyGmailError(403, { error: { errors: [{ reason: "userRateLimitExceeded" }] } })).toBe("rate_limited");
    expect(classifyGmailError(429, {})).toBe("rate_limited");
    expect(classifyGmailError(503, {})).toBe("server_error");
    expect(classifyGmailError(404, {})).toBe("not_found");
  });
});

describe("BP-03e our own Message-ID and X-GTM-Id on every email (EM-62)", () => {
  it("the raw message carries our Message-ID and X-GTM-Id, and refuses header injection", () => {
    // @spec: prompts/BP-03e-gmail-core-replies.md "send raw messages with our Message-ID and an `X-GTM-Id` header"
    const id = newMessageId(FOUNDER, "0d5e9a1c-1111-4c2b-9d7e-2f3a4b5c6d7e");
    expect(id).toMatch(/^<[^<>@\s]+@example\.com>$/);
    expect(newMessageId(FOUNDER, "a")).not.toBe(newMessageId(FOUNDER, "b"));
    const raw = buildRawMessage({ from: FOUNDER, to: TEST_RECIPIENT, subject: "Quick question", text: "Hi Dana", messageId: id, gtmId: "send-1", dateMs: T0 });
    expect(raw).toMatch(/^[A-Za-z0-9_-]+$/); // base64url, as messages.send expects
    const b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
    const text = new TextDecoder().decode(Uint8Array.from(atob(b64 + "===".slice((b64.length + 3) % 4)), (c) => c.charCodeAt(0)));
    const { headers, body } = parseRfc822(text);
    expect(headers["message-id"]).toBe(id);
    expect(headers["x-gtm-id"]).toBe("send-1");
    expect(headers.to).toBe(TEST_RECIPIENT);
    expect(body.trim()).toBe("Hi Dana");
    expect(() => buildRawMessage({ from: FOUNDER, to: "a@b.example\r\nBcc: x@y.example", subject: "s", text: "t", messageId: id, gtmId: "g", dateMs: T0 })).toThrow(MailHeaderError);
    expect(() => buildRawMessage({ from: FOUNDER, to: TEST_RECIPIENT, subject: "s\nBcc: x@y.example", text: "t", messageId: id, gtmId: "g", dateMs: T0 })).toThrow(MailHeaderError);
  });
});
