import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { researchedAccount } from "../support/account-page";
import { readAccountPage } from "@/lib/accounts/page";
import { draftInputCards } from "@/lib/evidence/cards";

// AI-42 (re-tested at BP-06; home BP-05a): same-name companies stay separate on the account
// page; one account's evidence never shows on, or feeds drafts for, the other.
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-42 same-name accounts stay separate on the account page", () => {
  it("\"Delta\" robotics and \"Delta\" airline: each page shows only its own cards", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-42 "Given two accounts with the same name and different domains, then they stay separate and the evidence of one never attaches to the other"
    db = await openMemoryDb();
    const a = await researchedAccount(db, "seed", { domain: "delta-robotics.example", name: "Delta" });
    const b = await researchedAccount(db, "seed", { ctx: a.ctx, domain: "delta-air.example", name: "Delta" });
    const pa = await readAccountPage(db, a.ctx.ws, a.accountId);
    const pb = await readAccountPage(db, b.ctx.ws, b.accountId);
    const ia = new Set(pa.cards.map((c: { cardId: string }) => c.cardId));
    for (const c of pb.cards) expect(ia.has(c.cardId)).toBe(false);
    for (const c of pa.cards) expect(c.url).toMatch(/delta-robotics\.example/);
    const da = (await draftInputCards(db, a.ctx.ws, a.accountId)).map((c: { cardId: string }) => c.cardId);
    for (const id of Object.values(b.claims)) expect(da).not.toContain(id);
  });
});
