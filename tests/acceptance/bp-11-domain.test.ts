// BP-11 tests-first (tests-ahead draft, D441): the sending-health step (F-S4-07, GC-E3,
// EM-51…EM-55, BR-10). SPF, DKIM and DMARC are read over DNS-over-HTTPS (BP-03e helper);
// signing is confirmed from the founder's own test message (DKIM-Signature d= and s=, d=
// aligned with From, that selector's key found). Plain verdicts; a lookup failure is never a
// pass; gmail.com senders show N/A. The Gmail path is blocked until the domain passes, the
// manual path is only warned. "Send a test to myself" goes only to the founder (D118, D440).
//
// Module API these tests fix (BP-11):
//   @/lib/health/domain   evaluateDomain({ fromAddress, doh, testMessage }) -> DomainVerdict
//                           DomainVerdict = { overall: "passes" | "needs_fix" | "couldnt_check" | "na", headline, fixes,
//                             spf, dkim, dmarc: { status: "pass" | "warn" | "fail" | "unknown" | "na", reason }, selector, signingConfirmed }
//                         spfLookupCount(domain, doh) -> { count, error: null | "too_many" | "multiple" | "lookup_failed" }
//                         dkimKeyBits(p) -> number;  parseDkimSignature(value) -> { d, s } | null
//                         recheckDomain(db, ctx, { fromAddress, doh, testMessage, nowMs, idempotencyId }) -> ActionResult<DomainVerdict>
//                         domainSendGate(db, { ws, fromAddress, mode: "gmail" | "manual" }) -> { ok, warnOnly, reason }
//                         shareableSteps(verdict, { domain }) -> string
//   @/lib/health/test-mail  sendTestToMyself(db, ctx, { gmail, founderEmail, nowMs, idempotencyId }) -> ActionResult<{ to }>
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { mailRig, FOUNDER, type MailRig } from "../support/mail";
import { ownerCtx, idem, seedOutreach, T0, auditCount } from "../support/outreach";
import { sendEmailToSelf } from "../support/seams";
import { dohFixture, dkimKey, goodZone, testMessage, type DnsZone } from "../support/bp11";
import { evaluateDomain, spfLookupCount, dkimKeyBits, parseDkimSignature, recheckDomain, domainSendGate, shareableSteps } from "@/lib/health/domain";
import { sendTestToMyself } from "@/lib/health/test-mail";

let db: Db | null = null;
let rig: MailRig | null = null;
afterEach(async () => {
  await db?.close();
  await rig?.db.close();
  db = null;
  rig = null;
});

const FROM = "founder@acme.example";
const zoneWith = (patch: DnsZone): DnsZone => ({ ...goodZone(), ...patch });

describe("BP-11 domain verdicts from DNS fixtures (EM-51…EM-55, F-S4-07)", () => {
  it("a domain whose records pass and whose test message is signed and aligned reads \"Your email passes\"", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Plain verdicts (\"Your email passes\" / \"Needs 1 fix\")"
    const v = await evaluateDomain({ fromAddress: FROM, doh: dohFixture(goodZone()).transport, testMessage: testMessage() });
    expect(v.overall).toBe("passes");
    expect(v.headline).toBe("Your email passes");
    expect([v.spf.status, v.dkim.status, v.dmarc.status]).toEqual(["pass", "pass", "pass"]);
    expect(v.selector).toBe("google");
    expect(v.signingConfirmed).toBe(true);
  });

  it("an SPF record needing 11 DNS lookups fails with a plain reason (more than 10)", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "An 11-lookup SPF record, two SPF records, a 512-bit DKIM key, or unaligned DMARC each show \"Needs a fix\" with the plain reason"
    const includes = Array.from({ length: 11 }, (_, i) => `include:s${i}.acme.example`).join(" ");
    const zone: DnsZone = { ...goodZone(), "acme.example": { TXT: [`v=spf1 ${includes} ~all`] } };
    for (let i = 0; i < 11; i++) zone[`s${i}.acme.example`] = { TXT: ["v=spf1 ip4:192.0.2.1 ~all"] };
    const doh = dohFixture(zone).transport;
    expect(await spfLookupCount("acme.example", doh)).toMatchObject({ count: 11, error: "too_many" });
    const v = await evaluateDomain({ fromAddress: FROM, doh, testMessage: testMessage() });
    expect(v.spf.status).toBe("fail");
    expect(v.spf.reason).toMatch(/10/);
    expect(v.overall).toBe("needs_fix");
    expect(v.headline).toBe("Needs 1 fix");
  });

  it("SPF lookups are counted through nested includes, a, mx, exists and redirect; exactly 10 passes", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md "count include/a/mx/exists/redirect recursively. Fail on >10"
    const zone: DnsZone = {
      ...goodZone(),
      "acme.example": { TXT: ["v=spf1 a mx include:n1.acme.example exists:%{i}.x.acme.example redirect=n2.acme.example"] },
      "n1.acme.example": { TXT: ["v=spf1 include:n3.acme.example include:n4.acme.example ~all"] },
      "n2.acme.example": { TXT: ["v=spf1 include:n5.acme.example include:n6.acme.example include:n7.acme.example ~all"] },
      "n3.acme.example": { TXT: ["v=spf1 ip4:192.0.2.3 ~all"] },
      "n4.acme.example": { TXT: ["v=spf1 ip4:192.0.2.4 ~all"] },
      "n5.acme.example": { TXT: ["v=spf1 ip4:192.0.2.5 ~all"] },
      "n6.acme.example": { TXT: ["v=spf1 ip4:192.0.2.6 ~all"] },
      "n7.acme.example": { TXT: ["v=spf1 ip4:192.0.2.7 ~all"] },
    };
    // a, mx, include n1, exists, redirect n2 = 5; n1's two includes = 7; n2's three includes = 10.
    expect(await spfLookupCount("acme.example", dohFixture(zone).transport)).toEqual({ count: 10, error: null });
  });

  it("two v=spf1 records fail (receivers treat SPF as broken)", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "two SPF records"
    const doh = dohFixture(zoneWith({ "acme.example": { TXT: ["v=spf1 include:_spf.google.com ~all", "v=spf1 include:mailgun.org ~all"] } })).transport;
    const v = await evaluateDomain({ fromAddress: FROM, doh, testMessage: testMessage() });
    expect(v.spf.status).toBe("fail");
    expect(v.spf.reason).toMatch(/two|more than one|2/i);
  });

  it("DKIM key length: 512 bits fails, 1024 warns, 2048 passes", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "a 512-bit DKIM key"
    expect(dkimKeyBits(dkimKey(512))).toBe(512);
    expect(dkimKeyBits(dkimKey(1024))).toBe(1024);
    expect(dkimKeyBits(dkimKey(2048))).toBe(2048);
    const verdict = async (bits: 512 | 1024 | 2048) =>
      (await evaluateDomain({ fromAddress: FROM, doh: dohFixture(zoneWith({ "google._domainkey.acme.example": { TXT: [`v=DKIM1; k=rsa; p=${dkimKey(bits)}`] } })).transport, testMessage: testMessage() })).dkim;
    expect((await verdict(512)).status).toBe("fail");
    expect((await verdict(512)).reason).toMatch(/short|1024|2048/i);
    expect((await verdict(1024)).status).toBe("warn");
    expect((await verdict(2048)).status).toBe("pass");
  });

  it("DMARC: aligned passes, p=none passes with a note, missing warns, unaligned fails", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "unaligned DMARC"
    const aligned = await evaluateDomain({ fromAddress: FROM, doh: dohFixture(zoneWith({ "_dmarc.acme.example": { TXT: ["v=DMARC1; p=quarantine"] } })).transport, testMessage: testMessage() });
    expect(aligned.dmarc.status).toBe("pass");
    const none = await evaluateDomain({ fromAddress: FROM, doh: dohFixture(goodZone()).transport, testMessage: testMessage() });
    expect(none.dmarc.status).toBe("pass");
    expect(none.dmarc.reason).toMatch(/p=none|monitor/i);
    const missingZone = goodZone();
    delete missingZone["_dmarc.acme.example"];
    const missing = await evaluateDomain({ fromAddress: FROM, doh: dohFixture(missingZone).transport, testMessage: testMessage() });
    expect(missing.dmarc.status).toBe("warn");
    const unaligned = await evaluateDomain({
      fromAddress: FROM,
      doh: dohFixture(zoneWith({ "google._domainkey.mailer.example": { TXT: [`v=DKIM1; k=rsa; p=${dkimKey(2048)}`] } })).transport,
      testMessage: testMessage({ dkimSignature: "v=1; a=rsa-sha256; d=mailer.example; s=google; h=from; bh=x; b=y" }),
    });
    expect(unaligned.dmarc.status).toBe("fail");
    expect(unaligned.dmarc.reason).toMatch(/align|match/i);
  });

  it("a gmail.com sender shows N/A for every DNS check, never PASS or FAIL, and makes no DNS lookups", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "a gmail.com sender shows N/A"
    const fx = dohFixture({});
    const v = await evaluateDomain({ fromAddress: "alicia.founder@gmail.com", doh: fx.transport, testMessage: null });
    expect(v.overall).toBe("na");
    expect([v.spf.status, v.dkim.status, v.dmarc.status]).toEqual(["na", "na", "na"]);
    expect(fx.calls).toEqual([]);
  });

  it("a DNS-over-HTTPS failure reads \"Couldn't check right now\", never a pass (network or server error)", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "A DNS-over-HTTPS failure shows \"Couldn't check right now\", never a pass"
    for (const mode of ["network", "server"] as const) {
      const v = await evaluateDomain({ fromAddress: FROM, doh: dohFixture(goodZone(), { fail: { "acme.example": mode } }).transport, testMessage: testMessage() });
      expect({ mode, overall: v.overall }).toEqual({ mode, overall: "couldnt_check" });
      expect(v.spf.status).toBe("unknown");
      expect(v.headline).toMatch(/couldn.t check right now/i);
    }
  });
});

describe("BP-11 signing confirmed from the founder's test message (GC-E3, EM-53)", () => {
  it("reads d= and s= from a DKIM-Signature header", () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "read DKIM-Signature d= and s="
    expect(parseDkimSignature("v=1; a=rsa-sha256; d=Acme.Example; s=google; h=from:to; bh=x; b=y")).toEqual({ d: "acme.example", s: "google" });
    expect(parseDkimSignature("garbage")).toBeNull();
  });

  for (const c of [
    { label: "no DKIM-Signature header", msg: testMessage({ dkimSignature: null }), reason: /couldn.t confirm signing/i },
    { label: "d= not aligned with From", msg: testMessage({ dkimSignature: "v=1; d=mailer.example; s=google; h=from; bh=x; b=y" }), reason: /align|match|acme\.example/i },
    { label: "the signing selector has no published key", msg: testMessage({ dkimSignature: "v=1; d=acme.example; s=s2027; h=from; bh=x; b=y" }), reason: /key|selector/i },
  ]) {
    it(`${c.label}: DKIM is not a pass, Gmail-path sending is blocked with the plain reason, the manual path is only warned`, async () => {
      // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "Gmail-path sending is blocked with a plain reason; the manual path warns only"
      db = await openMemoryDb();
      const ctx = await ownerCtx(db);
      const r = await recheckDomain(db, ctx, { fromAddress: FROM, doh: dohFixture(goodZone()).transport, testMessage: c.msg, nowMs: T0, idempotencyId: idem("recheck") });
      expect(r.ok).toBe(true);
      if (!r.ok || !r.data) return;
      expect(r.data.dkim.status).not.toBe("pass");
      expect(r.data.dkim.reason).toMatch(c.reason);
      expect(r.data.signingConfirmed).toBe(false);
      const gmailGate = await domainSendGate(db, { ws: ctx.ws, fromAddress: FROM, mode: "gmail" });
      expect(gmailGate.ok).toBe(false);
      expect(gmailGate.reason.length).toBeGreaterThan(0);
      const manualGate = await domainSendGate(db, { ws: ctx.ws, fromAddress: FROM, mode: "manual" });
      expect(manualGate).toMatchObject({ ok: true, warnOnly: true });
    });
  }

  it("Check again stores each verdict, its plain reason, the selector and the signing time in sending_domains", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "HEALTH.recheck (DNS failure: \"Couldn't check right now, try again\", never a pass)"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    const r = await recheckDomain(db, ctx, { fromAddress: FROM, doh: dohFixture(goodZone()).transport, testMessage: testMessage(), nowMs: T0, idempotencyId: idem("recheck") });
    expect(r.ok).toBe(true);
    const row = await db.query<{ domain: string; spf: string; dkim: string; dmarc: string; sel: string; signed: number; checked: number; reason: string }>(
      `select domain, spf, dkim, dmarc, dkim_selector as sel, dkim_reason as reason,
              (extract(epoch from signing_confirmed_at) * 1000)::float8 as signed, (extract(epoch from checked_at) * 1000)::float8 as checked
         from sending_domains`,
    );
    expect(row.rows).toHaveLength(1);
    expect(row.rows[0]).toMatchObject({ domain: "acme.example", spf: "pass", dkim: "pass", dmarc: "pass", sel: "google" });
    expect(Number(row.rows[0].signed)).toBe(T0);
    expect(Number(row.rows[0].checked)).toBe(T0);
    expect(row.rows[0].reason.length).toBeGreaterThan(0);
    expect((await domainSendGate(db, { ws: ctx.ws, fromAddress: FROM, mode: "gmail" })).ok).toBe(true);
  });

  it("a failed lookup on Check again stores unknown (never pass) and keeps Gmail-path sending blocked", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "HEALTH.recheck (DNS failure: \"Couldn't check right now, try again\", never a pass)"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    await recheckDomain(db, ctx, { fromAddress: FROM, doh: dohFixture(goodZone()).transport, testMessage: testMessage(), nowMs: T0, idempotencyId: idem("recheck") });
    const down = await recheckDomain(db, ctx, {
      fromAddress: FROM,
      doh: dohFixture(goodZone(), { fail: { "acme.example": "network", "_dmarc.acme.example": "network", "google._domainkey.acme.example": "network" } }).transport,
      testMessage: testMessage(),
      nowMs: T0 + 60_000,
      idempotencyId: idem("recheck"),
    });
    expect(down.ok).toBe(true);
    if (down.ok && down.data) expect(down.data.headline).toMatch(/couldn.t check right now/i);
    const row = await db.query<{ spf: string }>("select spf from sending_domains where domain = 'acme.example'");
    expect(row.rows[0].spf).toBe("unknown");
    expect((await domainSendGate(db, { ws: ctx.ws, fromAddress: FROM, mode: "gmail" })).ok).toBe(false);
  });

  it("the steps to share name each fix in plain words and the domain", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "\"Send these steps to whoever set up your website\""
    const v = await evaluateDomain({ fromAddress: FROM, doh: dohFixture(zoneWith({ "acme.example": { TXT: ["v=spf1 include:a ~all", "v=spf1 include:b ~all"] } })).transport, testMessage: testMessage({ dkimSignature: null }) });
    const text = shareableSteps(v, { domain: "acme.example" });
    expect(text).toContain("acme.example");
    expect(text).toMatch(/SPF/);
    expect(text).toMatch(/DKIM/);
    expect(text).not.toMatch(/undefined|null|\[object/);
  });
});

describe("BP-11 \"Send a test to myself\" goes only to the founder (D118, D440)", () => {
  it("sends exactly one email, addressed to the signed-in founder, with an audit row", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "\"Send a test to myself\" has only the signed-in founder's address as recipient"
    rig = await mailRig();
    const r = await sendTestToMyself(rig.db, rig.ctx, { gmail: rig.gmail, founderEmail: FOUNDER, nowMs: rig.clock.now, idempotencyId: idem("test") });
    expect(r.ok).toBe(true);
    expect(rig.fake.sendCount()).toBe(1);
    const sent = rig.fake.messages.filter((m) => m.labelIds.includes("SENT"));
    expect(sent).toHaveLength(1);
    expect(sent[0].headers.to.toLowerCase()).toContain(FOUNDER);
    expect(sent[0].headers.cc ?? "").toBe("");
    expect(sent[0].headers.bcc ?? "").toBe("");
    expect(await auditCount(rig.db, "health.testmail")).toBe(1);
  });

  it("the founder-own sender refuses any address in people, so a test can never reach a prospect", async () => {
    // @spec: prompts/BP-11-inbox-manual-optout-domain-legal-region.md "a test that tries any address in `people` is refused by the sender (D118, D440)"
    rig = await mailRig();
    const o = await seedOutreach(rig.db, { people: [{ email: "dana@example.com" }] });
    const r = await sendEmailToSelf(rig.db, { gmail: rig.gmail, founderEmail: FOUNDER, nowMs: rig.clock.now }, { to: o.people[0].email, subject: "Test", text: "Test" });
    expect(r.ok).toBe(false);
    expect(rig.fake.sendCount()).toBe(0);
  });
});
