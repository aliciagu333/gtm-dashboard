// BP-31 acceptance: company sign-in by Google's `hd` claim (F-S8-11, D640) and plain messages for a
// company block and for a person not on the 100-person test-user list (D642).
//
// Seams (D643):
//   @/lib/auth/domain  checkDomain({ restriction, identity: { email, email_verified, hd? } }) -> { ok } | { ok: false, code, message };
//                      completeSignIn({ restriction, identity, token }, { openDatabase, readDrive, discardToken }) -> result;
//                      setDomainRestriction(db, ctx, { domain, currentIdentity }); readDomainRestriction(db)
//   @/lib/backup/header buildBackupHeader(db) -> { domain_restriction, ... }
//   src/lib/auth/signin.ts interpretTokenResponse gains code "not_test_user"
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, ownerCtx, wsOf } from "../support/later";
import { checkDomain, completeSignIn, setDomainRestriction, readDomainRestriction } from "@/lib/auth/domain";
import { buildBackupHeader } from "@/lib/backup/header";
import { interpretTokenResponse } from "../../src/lib/auth/signin";

const id = (o: Partial<{ email: string; email_verified: boolean; hd: string }>) => ({ email: "dana@acme.example", email_verified: true, hd: "acme.example", ...o });

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("only accounts from the company domain (F-S8-11, D640)", () => {
  // @spec: prompts/BP-31-later-signin-data-location-verification.md "Given a workspace restricted to a domain When an account from another domain, a personal Gmail, an account whose email is on the domain but whose `hd` is not, or an account with an unverified email signs in Then it is refused with a plain reason and nothing is loaded (F-S8-11, D640)."
  it("admits only hd = domain with a verified email; email domain alone never admits; normalises case, spaces and punycode", () => {
    const r = "acme.example";
    expect(checkDomain({ restriction: r, identity: id({}) }).ok).toBe(true);
    expect(checkDomain({ restriction: " ACME.example ", identity: id({ hd: "Acme.Example" }) }).ok).toBe(true);
    expect(checkDomain({ restriction: "bücher.example", identity: id({ email: "a@xn--bcher-kva.example", hd: "xn--bcher-kva.example" }) }).ok).toBe(true);
    const refused = [
      id({ email: "sam@other.example", hd: "other.example" }),
      { email: "dana.personal@gmail.com", email_verified: true },
      id({ hd: "acme-alias.example" }),
      { email: "dana@acme.example", email_verified: true },
      id({ email_verified: false }),
    ];
    for (const identity of refused) {
      const res = checkDomain({ restriction: r, identity });
      expect(res.ok, JSON.stringify(identity)).toBe(false);
      expect((res as { message: string }).message, JSON.stringify(identity)).toMatch(/^[A-Z][^{}]*\.$/);
      expect((res as { message: string }).message).not.toMatch(/\bhd\b|claim|token|undefined/i);
    }
    expect(checkDomain({ restriction: null, identity: { email: "x@gmail.com", email_verified: true } }).ok).toBe(true);
  });

  // @spec: prompts/BP-31-later-signin-data-location-verification.md "a refusal discards the token and opens no database and reads no Drive"
  it("a refused sign-in discards the token and opens no database and reads no Drive", async () => {
    const calls: string[] = [];
    const deps = {
      openDatabase: async () => void calls.push("db"),
      readDrive: async () => void calls.push("drive"),
      discardToken: () => void calls.push("discard"),
    };
    const r = await completeSignIn({ restriction: "acme.example", identity: { email: "dana.personal@gmail.com", email_verified: true }, token: { accessToken: "t", scopes: [], email: "dana.personal@gmail.com", expiresAtMs: 1 } }, deps);
    expect(r.ok).toBe(false);
    expect(calls).toEqual(["discard"]);
    const ok = await completeSignIn({ restriction: "acme.example", identity: id({}), token: { accessToken: "t", scopes: [], email: "dana@acme.example", expiresAtMs: 1 } }, deps);
    expect(ok.ok).toBe(true);
    expect(calls).toContain("db");
  });

  // @spec: prompts/BP-31-later-signin-data-location-verification.md "the setting lives in `settings_local` and the backup header"
  it("turning it on needs the Owner's own account on that domain; it is audited and travels in the backup header", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const wrong = await setDomainRestriction(db, ownerCtx(ws), { domain: "acme.example", currentIdentity: { email: "dana.personal@gmail.com", email_verified: true } });
    expect(wrong.ok).toBe(false);
    expect(await readDomainRestriction(db)).toBeNull();
    const audits = await count(db, "select * from audit_log");
    expect((await setDomainRestriction(db, ownerCtx(ws), { domain: "ACME.example", currentIdentity: id({}) })).ok).toBe(true);
    expect(await readDomainRestriction(db)).toBe("acme.example");
    expect(await count(db, "select * from audit_log")).toBe(audits + 1);
    expect(await count(db, "select * from settings_local where value::text like '%acme.example%'")).toBeGreaterThanOrEqual(1);
    expect((await buildBackupHeader(db)).domain_restriction).toBe("acme.example");
  });
});

describe("the Workspace admin guide (F-S8-11)", () => {
  // @spec: prompts/BP-31-later-signin-data-location-verification.md "a guide for Google Workspace admins to trust our client ID in their app access controls; plain errors when a company blocks the app."
  it("ships a guide that tells an admin how to trust our client ID in app access control", async () => {
    const { existsSync, readFileSync } = await import("node:fs");
    const path = await import("node:path");
    const { ROOT } = await import("../support/helpers");
    const p = path.join(ROOT, "docs/WORKSPACE_ADMIN_GUIDE.md");
    expect(existsSync(p)).toBe(true);
    const g = readFileSync(p, "utf8");
    expect(g).toMatch(/app access control/i);
    expect(g).toMatch(/client ID/);
    expect(g).toMatch(/admin\.google\.com/);
  });
});

describe("plain messages for blocked apps and the test-user limit (D642)", () => {
  // @spec: prompts/BP-31-later-signin-data-location-verification.md "a runbook for the test-user list (it has no API and is edited by hand in the Google Cloud console; the app cannot manage it, and no test user's address is ever committed) and a plain in-app message for a person who is not on it (limit 100)"
  it("an admin policy block and a person not on the test-user list each get a plain message", () => {
    const opts = { nowMs: 1, neededScopes: [] as string[] };
    const admin = interpretTokenResponse({ error: "access_denied", error_description: "admin_policy_enforced" }, opts);
    expect(admin).toMatchObject({ ok: false, code: "admin_blocked" });
    const notTester = interpretTokenResponse(
      { error: "access_denied", error_description: "The app is currently being tested, and can only be accessed by developer-approved testers." },
      opts,
    );
    expect(notTester).toMatchObject({ ok: false, code: "not_test_user" });
    expect((notTester as { message: string }).message).toMatch(/test/i);
    expect((notTester as { message: string }).message).toMatch(/100/);
    expect((notTester as { message: string }).message).not.toMatch(/access_denied|developer-approved/);
  });
});
