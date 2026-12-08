// BP-31 (D640, D644): once the company rule is on, only an account that passes it may change or
// remove it, so a session from another account can never switch the rule off.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { ownerCtx, wsOf } from "../support/later";
import { setDomainRestriction, readDomainRestriction } from "@/lib/auth/domain";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const onDomain = { email: "dana@acme.example", email_verified: true, hd: "acme.example" };
const personal = { email: "dana.personal@gmail.com", email_verified: true };

describe("changing the company rule (D644)", () => {
  // @spec: prompts/BP-31-later-signin-data-location-verification.md "the Owner's own account must match when turning it on"
  it("an off-domain account can neither turn the rule off nor move it; the on-domain Owner can turn it off", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    expect((await setDomainRestriction(db, ownerCtx(ws), { domain: "acme.example", currentIdentity: onDomain })).ok).toBe(true);
    const off = await setDomainRestriction(db, ownerCtx(ws), { domain: null, currentIdentity: personal });
    expect(off.ok).toBe(false);
    expect((off as { message: string }).message).toMatch(/acme\.example/);
    const moved = await setDomainRestriction(db, ownerCtx(ws), { domain: "gmail.com", currentIdentity: personal });
    expect(moved.ok).toBe(false);
    expect(await readDomainRestriction(db)).toBe("acme.example");
    expect((await setDomainRestriction(db, ownerCtx(ws), { domain: null, currentIdentity: onDomain })).ok).toBe(true);
    expect(await readDomainRestriction(db)).toBeNull();
  });
});
