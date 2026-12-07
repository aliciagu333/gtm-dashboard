// BP-06 tests-first (tests-ahead draft): in-house email verification at $0 (F-S2-09, D118),
// "Verify again", "I confirm this address" and the region field.
//
// Module API these tests fix for the builder:
//   @/lib/verify/email
//     createEmailVerifier({ doh: DohTransport (BP-03e), gmailHistory?: (email) => Promise<boolean> })
//       -> { check(db, ws, email) -> { status: "valid" | "unverified" | "invalid", reason, via, roleAddress } }
//       valid only when syntax + MX pass AND the exact address is on a stored public source
//       (outcome ok) or in the founder's own Gmail history; DNS failure -> unverified with
//       "Couldn't check right now" (BR-10); disposable domain, no MX or bad syntax -> invalid.
//     DISPOSABLE_DOMAINS (bundled list); isQueueable(status) (valid | founder_confirmed only)
//   @/lib/people/actions
//     verifyPersonEmail(db, ctx, verifier, { personId, idempotencyId })  (PERSON.email.verify)
//     confirmPersonEmail(db, ctx, { personId, idempotencyId })            (PERSON.email.confirm)
//     setPersonRegion(db, ctx, { personId, region, idempotencyId })       (PERSON.region.set)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, dohFixture, idem, personOn, researchedAccount } from "../support/account-page";
import { insertSource } from "../support/research-engine";
import { createEmailVerifier, DISPOSABLE_DOMAINS, isQueueable } from "@/lib/verify/email";
import { verifyPersonEmail, confirmPersonEmail, setPersonRegion } from "@/lib/people/actions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const MX: Record<string, string[]> = { "acme.example": ["10 mx1.acme.example."], "mailinator.com": ["10 mx.mailinator.com."] };
const verifier = (mx: Record<string, string[] | "down"> = { ...MX }, gmail: string[] = []) =>
  createEmailVerifier({ doh: dohFixture(mx).transport, gmailHistory: async (e: string) => gmail.includes(e) });
async function publish(d: Db, ws: string, email: string) {
  await insertSource(d, ws, { url: "https://acme.example/contact", snapshot_text: `Questions about invoices? Write to ${email} any time.` });
}

describe("BP-06 email verification rules (F-S2-09)", () => {
  it("valid syntax + MX + published on a logged public page -> valid", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT16 "Given an address with valid syntax and MX that is published on a logged public page Then it is valid")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    await publish(db, s.ctx.ws, "jane.lee@acme.example");
    const r = await verifier().check(db, s.ctx.ws, "jane.lee@acme.example");
    expect(r).toMatchObject({ status: "valid", via: "published_source" });
    expect(isQueueable(r.status)).toBe(true);
  });

  it("the same address not published and not in the founder's Gmail history -> unverified, not queueable", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT16 "Given the same address not published anywhere and not in the founder's Gmail history Then it is unverified and cannot be queued")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const r = await verifier().check(db, s.ctx.ws, "jane.lee@acme.example");
    expect(r.status).toBe("unverified");
    expect(isQueueable(r.status)).toBe(false);
  });

  it("an address in the founder's own Gmail history -> valid via gmail_history", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "or appears in the founder's own Gmail history")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const r = await verifier(undefined, ["jane.lee@acme.example"]).check(db, s.ctx.ws, "jane.lee@acme.example");
    expect(r).toMatchObject({ status: "valid", via: "gmail_history" });
  });

  it("a published address that is only similar (another name at the domain) does not count", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "the exact address is published")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    await publish(db, s.ctx.ws, "j.lee@acme.example");
    expect((await verifier().check(db, s.ctx.ws, "jane.lee@acme.example")).status).toBe("unverified");
  });

  it("bad syntax, a disposable domain or a domain with no mail servers -> invalid", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT17 "Given a disposable domain, a domain with no MX, or bad syntax Then the address is invalid and cannot be queued")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    expect(DISPOSABLE_DOMAINS).toContain("mailinator.com");
    for (const e of ["jane.lee@", "jane lee@acme.example", "jane@@acme.example", "@acme.example", "jane@acme"]) {
      const r = await verifier().check(db, s.ctx.ws, e);
      expect({ e, status: r.status }).toEqual({ e, status: "invalid" });
      expect(isQueueable(r.status)).toBe(false);
    }
    await publish(db, s.ctx.ws, "temp@mailinator.com");
    expect((await verifier().check(db, s.ctx.ws, "temp@mailinator.com")).status).toBe("invalid");
    await publish(db, s.ctx.ws, "jane@nomail.example");
    expect((await verifier().check(db, s.ctx.ws, "jane@nomail.example")).status).toBe("invalid");
  });

  it("a role address (info@, sales@) is flagged", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "role addresses (info@, sales@) flagged")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    await publish(db, s.ctx.ws, "info@acme.example");
    const r = await verifier().check(db, s.ctx.ws, "info@acme.example");
    expect(r.roleAddress).toBe(true);
    expect((await verifier().check(db, s.ctx.ws, "jane.lee@acme.example")).roleAddress).toBe(false);
  });

  it("the DNS lookup fails -> unverified with \"Couldn't check right now\", never valid", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT19 "Given the DNS lookup fails Then the status stays unverified with \"Couldn't check right now\", never valid (BR-10)")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    await publish(db, s.ctx.ws, "jane.lee@acme.example");
    const r = await verifier({ "acme.example": "down" }).check(db, s.ctx.ws, "jane.lee@acme.example");
    expect(r.status).toBe("unverified");
    expect(r.reason).toBe("Couldn't check right now");
  });

  it("\"risky\" or \"unknown\" answers never become valid (AT10)", () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT10 "Given an address the verification adapter marks risky or unknown Then it is unverified and cannot be queued; only valid or founder-confirmed addresses can")
    for (const st of ["risky", "unknown", "unverified", "invalid", "", "VALID"]) expect({ st, q: isQueueable(st as never) }).toEqual({ st, q: false });
    expect(isQueueable("valid")).toBe(true);
    expect(isQueueable("founder_confirmed")).toBe(true);
  });
});

describe("BP-06 person email and region actions", () => {
  it("PERSON.email.verify: Verify again updates the status, check time and audit", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 PERSON.email.verify "Status updates | email_status updated; audit row")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const p = await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane.lee@acme.example", status: "unverified" });
    await publish(db, s.ctx.ws, "jane.lee@acme.example");
    const audit0 = await count(db, "select 1 from audit_log");
    const r = await verifyPersonEmail(db, s.ctx, verifier(), { personId: p, idempotencyId: idem("v") });
    expect(r.ok).toBe(true);
    const row = await db.query<{ s: string; via: string; checked: boolean }>(
      "select email_status as s, email_verified_via as via, email_checked_at is not null as checked from people where id = $1",
      [p],
    );
    expect(row.rows[0]).toEqual({ s: "valid", via: "published_source", checked: true });
    expect(await count(db, "select 1 from audit_log")).toBeGreaterThan(audit0);
  });

  it("PERSON.email.verify provider down: plain message, status unchanged", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 PERSON.email.verify "Provider down: plain message; status unchanged")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const p = await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane.lee@acme.example", status: "unverified" });
    const r = await verifyPersonEmail(db, s.ctx, verifier({ "acme.example": "down" }), { personId: p, idempotencyId: idem("v") });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toBe("Couldn't check right now");
    expect((await db.query<{ s: string }>("select email_status as s from people where id = $1", [p])).rows[0].s).toBe("unverified");
  });

  it("an address already invalid (a later bounce) is never turned valid by Verify again", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 scope "bounces later mark addresses invalid forever (BP-13)")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const p = await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane.lee@acme.example", status: "invalid" });
    await publish(db, s.ctx.ws, "jane.lee@acme.example");
    await verifyPersonEmail(db, s.ctx, verifier(), { personId: p, idempotencyId: idem("v") });
    expect((await db.query<{ s: string }>("select email_status as s from people where id = $1", [p])).rows[0].s).toBe("invalid");
  });

  it("PERSON.email.confirm: \"I confirm this address\" makes it queueable; the audit row names who vouched", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 AT18 "Given the Owner presses \"I confirm this address\" Then it can be queued and the audit row names who vouched")
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const owner = { ...s.ctx, actorId: "owner-user-1" };
    const p = await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane.lee@acme.example", status: "unverified" });
    const r = await confirmPersonEmail(db, owner, { personId: p, idempotencyId: idem("c") });
    expect(r.ok).toBe(true);
    const row = await db.query<{ s: string; via: string; by: string }>("select email_status as s, email_verified_via as via, email_confirmed_by as by from people where id = $1", [p]);
    expect(row.rows[0]).toEqual({ s: "founder_confirmed", via: "founder", by: "owner-user-1" });
    expect(isQueueable(row.rows[0].s as never)).toBe(true);
    expect(await count(db, "select 1 from audit_log where actor_id = 'owner-user-1' and subject = $1", [p])).toBeGreaterThan(0);
  });

  it("v1: only the Owner may vouch for an address", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 critical "every control here is the Owner's"; D118)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const p = await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane.lee@acme.example", status: "unverified" });
    for (const role of ["admin", "member", "viewer"] as const) {
      const r = await confirmPersonEmail(db, { ...s.ctx, role }, { personId: p, idempotencyId: idem("c") });
      expect(r).toMatchObject({ ok: false, code: "forbidden" });
    }
    expect((await db.query<{ s: string }>("select email_status as s from people where id = $1", [p])).rows[0].s).toBe("unverified");
  });

  it("PERSON.region.set saves a region with an audit row; an unknown value is refused", async () => {
    // @spec: prompts/BP-06-account-page-people-evidence.md
    // (traces to: prompts/BP-06 PERSON.region.set "Region field (US / UK / EU / Canada / Other) | people.region; audit row"; D108)
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    const p = await personOn(db, s.ctx, s.accountId, { name: "Jane Lee", email: "jane.lee@acme.example" });
    expect((await db.query<{ r: string | null }>("select region as r from people where id = $1", [p])).rows[0].r ?? "unknown").toBe("unknown");
    for (const region of ["us", "uk", "eu", "ca", "other"]) {
      const r = await setPersonRegion(db, s.ctx, { personId: p, region, idempotencyId: idem("r") });
      expect(r.ok).toBe(true);
      expect((await db.query<{ r: string }>("select region as r from people where id = $1", [p])).rows[0].r).toBe(region);
    }
    expect((await setPersonRegion(db, s.ctx, { personId: p, region: "mars" as never, idempotencyId: idem("r") })).ok).toBe(false);
    expect(await count(db, "select 1 from audit_log where subject = $1", [p])).toBeGreaterThanOrEqual(5);
  });
});
