import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { personOn, researchedAccount } from "../support/account-page";
import { reviewGateGaps } from "@/lib/accounts/review-gate";

// AI-43 (home BP-06): person mix-ups. A person counts as a verified contact only with evidence
// tying name, company and current role inside the freshness window (or the founder's own
// data); otherwise the account is not ready for review and nothing can send to them. The
// contact-finder cases (same name, former employee, wrong company) are in
// tests/acceptance/bp-06-contacts.test.ts.
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-43 a contact needs a role tie-in", () => {
  it("a person with a valid email but no evidence tying name, company and role is not a verified contact", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-43 "Given a person without a role tie-in, then canSend's \"email valid\" step fails"
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    await db.raw.query("update accounts set status = 'watch' where id = $1", [s.accountId]);
    await db.raw.query("update accounts set status = 'queued' where id = $1", [s.accountId]);
    await db.raw.query(
      "insert into account_hypotheses (workspace_id, account_id, sentence, why_them_claim, why_now_claim) values ($1, $2, 'Acme closes by hand', $3, $4)",
      [s.ctx.ws, s.accountId, s.claims[1], s.claims[7]],
    );
    await personOn(db, s.ctx, s.accountId, { name: "John Smith", email: "john@acme.example", status: "valid" });
    expect(await reviewGateGaps(db, s.accountId)).toContain("email");
    await expect(db.raw.query("update accounts set status = 'awaiting_owner' where id = $1", [s.accountId])).rejects.toThrow();
  });
});
