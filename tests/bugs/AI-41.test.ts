import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { researchedAccount } from "../support/account-page";
import { NOW } from "../support/research-engine";
import { draftInputCards } from "@/lib/evidence/cards";
import { readAccountPage } from "@/lib/accounts/page";
import { runWhyWriter } from "@/lib/agents/why-writer";

// AI-41 (home BP-06, also BP-07): stale evidence presented as current. A card past its
// criterion's window (e.g. a 400-day-old funding page) is greyed on the account page, never
// reaches the draft-input query, and is never offered to the Why writer as current.
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-41 stale evidence is never current", () => {
  it("evidence dated 400 days ago is stale: greyed, out of the draft input, not offered to the writer", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-41 "Given evidence dated 400 days ago, then the writer prompt marks it stale"
    db = await openMemoryDb();
    const s = await researchedAccount(db, "seed");
    // the funding card (criterion 7 at seed is the trigger) is 400 days old
    await db.raw.query("update sources set published_at = now() - interval '400 days' where id = $1", [s.sources[7]]);
    await db.raw.query("update criterion_checks set source_date = now() - interval '400 days' where claim_id = $1", [s.claims[7]]);
    const page = await readAccountPage(db, s.ctx.ws, s.accountId);
    expect(page.cards.find((c: { cardId: string }) => c.cardId === s.claims[7])?.stale).toBe(true);
    expect((await draftInputCards(db, s.ctx.ws, s.accountId)).map((c: { cardId: string }) => c.cardId)).not.toContain(s.claims[7]);
    let offered: string[] = [];
    await runWhyWriter(
      db,
      {
        write: async (input: { cards: { cardId: string }[] }) => {
          offered = input.cards.map((c) => c.cardId);
          return { hypothesis: "x", why_them: null, why_now: null, strength: "None", decision_headline: "Wait" };
        },
      },
      { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW },
    );
    expect(offered.length).toBeGreaterThan(0);
    expect(offered).not.toContain(s.claims[7]);
  });
});
