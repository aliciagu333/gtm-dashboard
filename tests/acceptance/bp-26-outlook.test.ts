// BP-26 acceptance (tests-first, tests-ahead draft): Outlook (F-S4-01 Should) through the mail
// adapter, against the fake Outlook and fake MSAL in tests/support/fake-outlook.ts (D592, D593).
// The provider-neutral rows (send, capture, health, duplicate, expired checkpoint) are in
// bp-26-mail-suite.test.ts; this file holds what only Outlook has.
//
// Module API these tests fix (BP-26):
//   @/lib/auth/microsoft  OUTLOOK_SCOPES = ["Mail.Send", "Mail.Read"]; MS_AUTHORITY = "https://login.microsoftonline.com/common"
//                         msalConfig(clientId) -> MSAL Configuration ({ auth: { clientId, authority }, cache: { cacheLocation: "memoryStorage" } })
//                         connectOutlook(db, ctx, { msal, idempotencyId, nowMs }) -> ActionResult<{ mailboxId, address }>
//                           refused: { ok: false, code, message, manualPath: true } for a tenant that blocks apps or needs admin approval
//                         disconnectOutlook(db, ctx, { mailboxId, idempotencyId, nowMs }) -> ActionResult
//                         (msal = the PublicClientApplication surface: loginPopup / acquireTokenPopup / acquireTokenSilent)
//   @/lib/mail/outlook    OutlookAdapter({ transport, getToken, nowMs }); GRAPH_API_BASE = "https://graph.microsoft.com/v1.0/";
//                         OUTLOOK_NO_WATCHER_NOTE (plain words: no Reply watcher; replies are checked while the app is open)
//   reply_checks kind 'outlook' stores Graph's delta links (D590).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { fakeMsal, OUTLOOK_TEST_TOKEN, header } from "../support/fake-outlook";
import { outlookRig, type ProviderRig } from "../support/mail-providers";
import { T0, auditCount, dumpAllText, idem, ownerCtx, wsOf } from "../support/bp26";
import { OUTLOOK_SCOPES, MS_AUTHORITY, msalConfig, connectOutlook, disconnectOutlook } from "@/lib/auth/microsoft";
import { GRAPH_API_BASE, OUTLOOK_NO_WATCHER_NOTE } from "@/lib/mail/outlook";

let db: Db | null = null;
let rig: (ProviderRig & { fake: import("../support/fake-outlook").FakeOutlook }) | null = null;
afterEach(async () => {
  await db?.close();
  await rig?.close();
  db = null;
  rig = null;
});

const SIGN_IN_BASICS = ["openid", "profile", "offline_access", "email"];

describe("BP-26 Outlook sign-in (F-S4-01, EM-25 re-test)", () => {
  it("asks for exactly Mail.Send and Mail.Read; never Mail.ReadWrite, drafts or settings", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Outlook requests exactly `Mail.Send` and `Mail.Read` (plus sign-in basics MSAL adds); never `Mail.ReadWrite`, drafts or settings (EM-25)."
    expect([...OUTLOOK_SCOPES].sort()).toEqual(["Mail.Read", "Mail.Send"]);
    for (const s of OUTLOOK_SCOPES) expect(s).not.toMatch(/ReadWrite|MailboxSettings|Shared|\.All$/);
  });

  it("MSAL uses authority common (work and personal accounts), the popup flow, and a token cache in memory only", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "MSAL.js, authorization code with PKCE, popup, authority `common`, token in memory, Mail.Send + Mail.Read"
    expect(MS_AUTHORITY).toBe("https://login.microsoftonline.com/common");
    const cfg = msalConfig("00000000-0000-0000-0000-00000000c1d0");
    expect(cfg.auth.authority).toBe(MS_AUTHORITY);
    expect(cfg.auth.clientId).toBe("00000000-0000-0000-0000-00000000c1d0");
    expect(cfg.cache?.cacheLocation).toBe("memoryStorage");
    expect((cfg.cache as { storeAuthStateInCookie?: boolean } | undefined)?.storeAuthStateInCookie ?? false).toBe(false);
  });

  it("Connect Outlook: popup only, scopes as fixed, a mailbox row with mail_provider outlook, an audit row, and the token stored nowhere", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Outlook connects with Mail.Send + Mail.Read only, token in memory only"
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const msal = fakeMsal({ address: "Founder@Outlook.example", nowMs: () => T0 });
    const r = await connectOutlook(db, ownerCtx(ws), { msal, idempotencyId: idem("connect"), nowMs: T0 });
    expect(r.ok).toBe(true);
    expect(msal.calls.length).toBeGreaterThan(0);
    for (const c of msal.calls) {
      expect(["loginPopup", "acquireTokenPopup", "acquireTokenSilent"]).toContain(c.method);
      for (const s of c.scopes) expect([...OUTLOOK_SCOPES, ...SIGN_IN_BASICS]).toContain(s);
    }
    const asked = new Set(msal.calls.flatMap((c) => c.scopes));
    expect(asked.has("Mail.Send") && asked.has("Mail.Read")).toBe(true);
    const mb = await db.query<{ address: string; mail_provider: string }>("select address, mail_provider from mailboxes");
    expect(mb.rows).toEqual([{ address: "founder@outlook.example", mail_provider: "outlook" }]);
    expect(await auditCount(db, "inbox.outlook%")).toBeGreaterThanOrEqual(1);
    expect(await dumpAllText(db)).not.toContain(OUTLOOK_TEST_TOKEN);
  });

  for (const mode of ["consent_required", "admin_approval"] as const) {
    it(`a tenant that ${mode === "admin_approval" ? "needs admin approval" : "blocks apps"} gets a plain message and the manual path; nothing is written`, async () => {
      // @spec: prompts/BP-26-sending-reply-extras.md "A tenant that blocks apps gives a plain message and the manual path."
      db = await openMemoryDb();
      const ws = await wsOf(db);
      const r = await connectOutlook(db, ownerCtx(ws), { msal: fakeMsal({ mode, nowMs: () => T0 }), idempotencyId: idem("connect"), nowMs: T0 });
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.message).not.toMatch(/AADSTS|invalid_grant|access_denied/);
      expect(r.message).toMatch(/admin|organi[sz]ation|IT/i);
      expect((r as { manualPath?: boolean }).manualPath).toBe(true);
      expect((await db.query("select 1 from mailboxes")).rows).toHaveLength(0);
    });
  }

  it("Disconnect Outlook pauses the mailbox, blocks its queued sends and writes an audit row", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md ""Disconnect Outlook": mailbox paused, queued sends blocked, audit row; back to the inbox step."
    rig = await outlookRig();
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:off" });
    const r = await disconnectOutlook(rig.db, rig.ctx, { mailboxId: rig.mailboxId, idempotencyId: idem("off"), nowMs: rig.clock.now });
    expect(r.ok).toBe(true);
    const mb = await rig.db.query<{ paused_reason: string | null }>("select paused_reason from mailboxes where id = $1", [rig.mailboxId]);
    expect(mb.rows[0].paused_reason).toBeTruthy();
    expect((await rig.process(q.sendId)).result).not.toBe("sent");
    expect(rig.fake.sendMailCalls()).toBe(0);
    expect(await auditCount(rig.db, "inbox.outlook%")).toBeGreaterThanOrEqual(1);
  });
});

describe("BP-26 Outlook adapter on Graph (D592)", () => {
  it("sends MIME through /me/sendMail on graph.microsoft.com, with X-GTM-Id and at most 5 x- headers", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "Outlook sends MIME through `sendMail` and every send carries our `X-GTM-Id` (Graph accepts only `x-` headers)"
    expect(GRAPH_API_BASE).toBe("https://graph.microsoft.com/v1.0/");
    rig = await outlookRig();
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:mime" });
    expect((await rig.process(q.sendId)).result).toBe("sent");
    const posts = rig.fake.requests.filter((r) => r.method === "POST");
    expect(posts.map((r) => r.path)).toEqual(["/v1.0/me/sendMail"]);
    expect(rig.fake.hosts()).toEqual(["graph.microsoft.com"]);
    const [m] = rig.fake.sent();
    expect(header(m, "X-GTM-Id")).toBe(q.messageId);
    expect(m.headers.filter((h) => /^x-/i.exec(h.name)).length).toBeLessThanOrEqual(5);
  });

  it("Exchange rewrites Message-ID: proof still comes from Sent Items by X-GTM-Id, and the reply to the rewritten id is matched", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "proof of send and the pre-send duplicate check scan recent Sent Items for it (proof_source sent_folder)"
    rig = await outlookRig();
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:rewrite" });
    await rig.process(q.sendId);
    const [m] = rig.fake.sent();
    expect(m.internetMessageId).not.toBe(q.messageId); // the fake behaves like Exchange
    const row = await rig.sendRow(q.sendId);
    expect(row.proof_source).toBe("sent_folder");
    expect(row.provider_message_id).toBe(m.id);
    expect(row.provider_thread_id).toBe(m.conversationId);
    rig.clock.now += 30_000;
    rig.fake.deliver({ from: rig.recipient, subject: "Re: Support onboarding", body: "Happy to chat.", replyTo: m });
    await rig.check();
    const replies = await rig.db.query<{ n: number }>("select count(*)::int as n from replies where from_address = $1", [rig.recipient]);
    expect(Number(replies.rows[0].n)).toBe(1);
  });

  it("never calls anything beyond Mail.Send + Mail.Read: no drafts, no createReply, no PATCH, no settings", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "never `Mail.ReadWrite`, drafts or settings (EM-25)"
    rig = await outlookRig();
    await rig.check();
    const q = await rig.queue({ sendKey: "bp26:surface" });
    await rig.process(q.sendId);
    rig.fake.deliver({ from: rig.recipient, subject: "Re: Support onboarding", body: "ok", folder: "junkemail", replyTo: rig.fake.sent()[0] });
    await rig.check();
    for (const r of rig.fake.requests) {
      expect({ r, ok: r.method === "GET" || (r.method === "POST" && r.path === "/v1.0/me/sendMail") }).toEqual({ r, ok: true });
      expect(r.path).not.toMatch(/draft|createReply|mailboxSettings|\/move|\/copy/i);
    }
  });

  it("each check stores Graph's delta links in reply_checks (kind outlook) for Inbox and Junk Email; an expired link is replaced after the full scan", async () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "`reply_checks` kind `outlook` carrying Graph's delta link"
    rig = await outlookRig();
    await rig.check();
    const links = async () =>
      (await rig!.db.query<{ delta_link: string }>("select delta_link from reply_checks where kind = 'outlook' and delta_link is not null order by delta_link")).rows.map((r) => r.delta_link);
    const first = await links();
    expect(first.some((l) => /inbox/i.exec(l))).toBe(true);
    expect(first.some((l) => /junkemail/i.exec(l))).toBe(true);
    for (const l of first) expect(new URL(l).host).toBe("graph.microsoft.com");
    rig.fake.fault("delta_expired");
    rig.clock.now += 3 * 24 * 3600_000;
    expect((await rig.check()).ok).toBe(true);
    rig.fake.clear("delta_expired");
    const scans = rig.fake.requests.filter((r) => /receivedDateTime/i.exec(decodeURIComponent(r.search)));
    expect(scans.length).toBeGreaterThanOrEqual(2); // Inbox and Junk Email, since the last good check
    const second = await links();
    expect(second).not.toEqual(first);
  });

  it("there is no app-closed Reply watcher for Outlook, and the app says so in plain words", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "No app-closed Reply watcher on Outlook in v1: the app says so"
    expect(OUTLOOK_NO_WATCHER_NOTE).toMatch(/open/i);
    expect(OUTLOOK_NO_WATCHER_NOTE).not.toMatch(/Graph|delta|API|webhook|subscription/i);
    expect(OUTLOOK_NO_WATCHER_NOTE.split(/\s+/).length).toBeLessThanOrEqual(30);
  });
});
