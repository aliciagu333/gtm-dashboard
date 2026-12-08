// BP-11 tests-first (tests-ahead draft, D441): the inbox step's address check (GC-A8, EM-14),
// the opt-out header and footer line on every email (GC-D6, EM-43), Reply-To = From (EM-15),
// and code-only opt-out capture at the reply check (GC-D6, EM-71): a reply with subject
// "unsubscribe" (the mailto link) or saying STOP / remove me / unsubscribe, in Inbox or Spam,
// suppresses the person at the next check without AI.
//
// Module API these tests fix (BP-11):
//   @/lib/setup/inbox           checkSendingAddress({ address, signedInEmail, verifiedAliases }) -> { ok } | { ok: false, code: "not_your_address", message }
//                               listVerifiedAliases(gmail: GmailAdapter) -> GmailResult<string[]>  (GET settings/sendAs, accepted only)
//                               setSendingAddress(db, ctx, { mailboxId, address, signedInEmail, verifiedAliases, idempotencyId })
//   @/lib/compliance/optout     UNSUBSCRIBE_SUBJECT, OPT_OUT_LINE, unsubscribeMailto(from), listUnsubscribeHeader(from),
//                               optOutFooter(from), detectOptOut({ subject, body }) -> { optOut, by: "subject" | "keyword" | null }
//   BP-03e's runReplyCheck calls suppress() (BP-11 suppress.ts) for an opt-out reply and writes opt_out_events.
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { mailRig, ALLOWLIST, TEST_RECIPIENT, ZONE, FOUNDER, type MailRig } from "../support/mail";
import { seedOutreach, stepStatus, count } from "../support/outreach";
import { createSuppressionChecker } from "../support/seams";
import { GmailAdapter, GMAIL_API_BASE } from "@/lib/mail/gmail";
import { queueSend, processSend } from "@/lib/send/outbox";
import { startSendSession } from "@/lib/send/session";
import { runReplyCheck } from "@/lib/mail/reply-check";
import { checkSendingAddress, listVerifiedAliases, setSendingAddress } from "@/lib/setup/inbox";
import { UNSUBSCRIBE_SUBJECT, OPT_OUT_LINE, unsubscribeMailto, listUnsubscribeHeader, optOutFooter, detectOptOut } from "@/lib/compliance/optout";

let rig: MailRig | null = null;
afterEach(async () => {
  await rig?.db.close();
  rig = null;
});

const SEND_AS = {
  sendAs: [
    { sendAsEmail: "founder@example.com", isPrimary: true, verificationStatus: "accepted" },
    { sendAsEmail: "hello@example.com", isPrimary: false, verificationStatus: "accepted" },
    { sendAsEmail: "sales@example.com", isPrimary: false, verificationStatus: "pending" },
  ],
};

describe("BP-11 inbox step: only the founder's own Gmail or a verified alias (GC-A8, EM-14)", () => {
  it("accepts the signed-in address and a verified alias; refuses any other address with a plain reason", () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "A sending address that is not the signed-in founder's Gmail or a verified alias is refused"
    const base = { signedInEmail: "Founder@Example.com", verifiedAliases: ["hello@example.com"] };
    expect(checkSendingAddress({ ...base, address: "founder@example.com" }).ok).toBe(true);
    expect(checkSendingAddress({ ...base, address: " HELLO@example.com " }).ok).toBe(true);
    for (const address of ["sales@example.com", "cofounder@example.com", "founder@example.co", "founder@example.com.evil.test"]) {
      const r = checkSendingAddress({ ...base, address });
      expect({ address, ok: r.ok }).toEqual({ address, ok: false });
      if (!r.ok) {
        expect(r.code).toBe("not_your_address");
        expect(r.message.length).toBeGreaterThan(0);
      }
    }
  });

  it("reads verified aliases from Gmail's sendAs list on www.googleapis.com, keeping only verificationStatus accepted", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "`users.settings.sendAs.list` with `verificationStatus` accepted"
    const seen: Array<{ method: string; path: string }> = [];
    const gmail = new GmailAdapter({
      transport: async (req) => {
        seen.push({ method: req.method, path: req.path });
        return { status: 200, body: SEND_AS };
      },
      getToken: () => ({ accessToken: "ya29.TESTONLY", scopes: [], email: FOUNDER, expiresAtMs: Date.parse("2026-12-07T18:00:00Z") }),
      nowMs: () => Date.parse("2026-12-07T17:00:00Z"),
    });
    const r = await listVerifiedAliases(gmail);
    expect(r).toEqual({ ok: true, data: ["founder@example.com", "hello@example.com"] });
    expect(seen).toEqual([{ method: "GET", path: "settings/sendAs" }]);
    expect(GMAIL_API_BASE.startsWith("https://www.googleapis.com/")).toBe(true);
  });

  it("setSendingAddress refuses another address and writes nothing; the founder's own address is saved with an audit row", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "A sending address that is not the signed-in founder's Gmail or a verified alias is refused"
    rig = await mailRig();
    const before = await rig.db.query("select * from mailboxes");
    const bad = await setSendingAddress(rig.db, rig.ctx, {
      mailboxId: rig.mailboxId,
      address: "cofounder@example.com",
      signedInEmail: FOUNDER,
      verifiedAliases: [],
      idempotencyId: "addr:1",
    });
    expect(bad.ok).toBe(false);
    expect((await rig.db.query("select * from mailboxes")).rows).toEqual(before.rows);
    const good = await setSendingAddress(rig.db, rig.ctx, {
      mailboxId: rig.mailboxId,
      address: "hello@example.com",
      signedInEmail: FOUNDER,
      verifiedAliases: ["hello@example.com"],
      idempotencyId: "addr:2",
    });
    expect(good.ok).toBe(true);
    expect((await rig.db.query<{ f: string }>("select from_address as f from mailboxes where id = $1", [rig.mailboxId])).rows[0].f).toBe("hello@example.com");
    expect(await count(rig.db, "select count(*)::int as n from audit_log where action = 'inbox.address'")).toBe(1);
  });
});

describe("BP-11 every email carries a working opt-out (GC-D6, EM-43, EM-15)", () => {
  it("the opt-out pieces have the fixed wording: mailto with subject unsubscribe and \"Reply STOP or click unsubscribe\"", () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "`List-Unsubscribe: <mailto:{founder}?subject=unsubscribe>` plus visible \"Reply STOP or click unsubscribe\""
    expect(UNSUBSCRIBE_SUBJECT).toBe("unsubscribe");
    expect(OPT_OUT_LINE).toBe("Reply STOP or click unsubscribe");
    expect(unsubscribeMailto("founder@example.com")).toBe("mailto:founder@example.com?subject=unsubscribe");
    expect(listUnsubscribeHeader("founder@example.com")).toBe("<mailto:founder@example.com?subject=unsubscribe>");
    const footer = optOutFooter("founder@example.com");
    expect(footer).toContain(OPT_OUT_LINE);
    expect(footer).toContain("mailto:founder@example.com?subject=unsubscribe");
  });

  it("an email Gmail receives carries List-Unsubscribe (mailto) and Reply-To equal to From", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "An email built for sending carries a `List-Unsubscribe` mailto header and a visible \"Reply STOP or click unsubscribe\" line"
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
    if (!s.ok) throw new Error(s.message);
    const q = await queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: TEST_RECIPIENT, subject: "Hello", text: "Hi Dana", sendKey: "test:optout" }, { nowMs: rig.clock.now });
    const out = await processSend(rig.db, q.sendId, { gmail: rig.gmail, session: s.session, token: rig.token, appEnv: "development", allowlist: ALLOWLIST, nowMs: rig.clock.now, zone: ZONE });
    expect(out.result).toBe("sent");
    const sent = rig.fake.sentWithMessageId(q.messageId);
    expect(sent).toHaveLength(1);
    const h = sent[0].headers;
    expect(h["list-unsubscribe"]).toBe("<mailto:founder@example.com?subject=unsubscribe>");
    expect(h["reply-to"]).toBe(h.from);
  });
});

describe("BP-11 opt-out replies are caught by code at the next reply check (GC-D6, EM-71)", () => {
  it("detectOptOut: the unsubscribe subject, STOP, remove me and unsubscribe words count; ordinary replies do not", () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "recognises the subject and STOP / \"remove me\" / unsubscribe by code (no AI)"
    expect(detectOptOut({ subject: "unsubscribe", body: "" })).toEqual({ optOut: true, by: "subject" });
    expect(detectOptOut({ subject: "Unsubscribe", body: "sent from my phone" })).toEqual({ optOut: true, by: "subject" });
    for (const body of ["STOP", "stop", "Stop.", "Please remove me from your list", "unsubscribe me please", "UNSUBSCRIBE"]) {
      expect({ body, r: detectOptOut({ subject: "Re: Quick question", body }) }).toEqual({ body, r: { optOut: true, by: "keyword" } });
    }
    for (const body of ["Thanks, tell me more", "Can we talk Thursday?", "Don't stop the good work, let's chat", "We use a non-stop pipeline"]) {
      expect({ body, r: detectOptOut({ subject: "Re: Quick question", body }) }).toEqual({ body, r: { optOut: false, by: null } });
    }
  });

  it("the opt-out detector is code only: it imports nothing from the AI client", () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "suppresses the person by code at the next reply check without AI"
    const src = readFileSync(path.join(ROOT, "src", "lib", "compliance", "optout.ts"), "utf8");
    expect(src).not.toMatch(/from\s+["']@\/lib\/ai\//);
    expect(src).not.toMatch(/anthropic/i);
  });

  for (const c of [
    { label: "a mailto unsubscribe (subject \"unsubscribe\") in Inbox", subject: "unsubscribe", body: "", folder: "INBOX" as const },
    { label: "a STOP reply in Spam", subject: "Re: Hello", body: "STOP", folder: "SPAM" as const },
    { label: "a \"remove me\" reply in Inbox", subject: "Re: Hello", body: "Please remove me", folder: "INBOX" as const },
  ]) {
    it(`${c.label} suppresses the person at the next check, cancels their unsent steps and logs an opt-out event`, async () => {
      // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "suppresses the person by code at the next reply check without AI, and later sends are refused"
      rig = await mailRig();
      const o = await seedOutreach(rig.db, { approve: true, people: [{ email: TEST_RECIPIENT }], steps: [{ status: "scheduled" }, { status: "to_paste" }, { status: "pasted" }] });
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
      if (!s.ok) throw new Error(s.message);
      const q = await queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: TEST_RECIPIENT, subject: "Hello", text: "Hi", sendKey: "test:first" }, { nowMs: rig.clock.now });
      await processSend(rig.db, q.sendId, { gmail: rig.gmail, session: s.session, token: rig.token, appEnv: "development", allowlist: ALLOWLIST, nowMs: rig.clock.now, zone: ZONE });
      const checker = createSuppressionChecker(rig.db);
      expect(await checker.isSuppressed(rig.ws, { email: TEST_RECIPIENT })).toBe(false);
      rig.clock.now += 30_000;
      rig.fake.deliver({ from: `Dana <${TEST_RECIPIENT}>`, subject: c.subject, body: c.body, folder: c.folder, inReplyTo: c.subject === "unsubscribe" ? undefined : q.messageId });
      const check = await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
      expect(check.ok).toBe(true);
      expect(await checker.isSuppressed(rig.ws, { email: TEST_RECIPIENT })).toBe(true);
      for (const st of o.steps) expect(await stepStatus(rig.db, st.id)).toBe("cancelled");
      expect(await count(rig.db, "select count(*)::int as n from opt_out_events where person_id = $1", [o.people[0].id])).toBe(1);
    });
  }

  it("an ordinary reply is not an opt-out: nobody is suppressed", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "recognises the subject and STOP / \"remove me\" / unsubscribe by code (no AI)"
    rig = await mailRig();
    await seedOutreach(rig.db, { approve: true, people: [{ email: TEST_RECIPIENT }] });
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
    if (!s.ok) throw new Error(s.message);
    const q = await queueSend(rig.db, { ws: rig.ws, mailboxId: rig.mailboxId, to: TEST_RECIPIENT, subject: "Hello", text: "Hi", sendKey: "test:first" }, { nowMs: rig.clock.now });
    await processSend(rig.db, q.sendId, { gmail: rig.gmail, session: s.session, token: rig.token, appEnv: "development", allowlist: ALLOWLIST, nowMs: rig.clock.now, zone: ZONE });
    rig.clock.now += 30_000;
    rig.fake.deliver({ from: TEST_RECIPIENT, subject: "Re: Hello", body: "Sounds interesting, tell me more", inReplyTo: q.messageId });
    await runReplyCheck(rig.db, rig.mailboxId, { gmail: rig.gmail, nowMs: rig.clock.now });
    expect(await createSuppressionChecker(rig.db).isSuppressed(rig.ws, { email: TEST_RECIPIENT })).toBe(false);
    expect(await count(rig.db, "select count(*)::int as n from opt_out_events")).toBe(0);
  });
});
