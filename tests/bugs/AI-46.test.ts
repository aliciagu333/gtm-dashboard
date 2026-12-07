// AI-46 (home BP-05a): "Meets N of 10" is computed in code from criterion checks with a
// verified card, never from the model's own count.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { daysAgo, idem, insertClaim, insertSource, withStage } from "../support/research-engine";
import { upsertAccount } from "@/lib/research/accounts";
import { applyModelCriteria, fitOf } from "@/lib/research/rubric";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-46 N is counted by code", () => {
  it("the model says 10 met while only 7 checks have valid cards: N = 7", async () => {
    // @spec: prompts/BP-05a-research-engine.md acceptance 4; BUG_PREVENTION AI-46
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") });
    const accountId = a.ok && a.data ? a.data.accountId : "";
    const cards: string[] = [];
    for (let i = 1; i <= 10; i++) {
      const src = await insertSource(db, ctx.ws, { url: `https://acme.example/p/${i}`, published_at: daysAgo(3), snapshot_text: `Acme fact ${i} stated on this page plainly.` });
      // Cards 8–10 were never found on their page (excerpt_found false): not valid evidence.
      cards.push(await insertClaim(db, ctx.ws, src, { subject: "acme.example", quote: `Acme fact ${i} stated on this page plainly`, excerpt_found: i <= 7 }));
    }
    const raw = { results: cards.map((id, i) => ({ criterion: i + 1, state: "met", card_ids: [id] })), met_count: 10 };
    await applyModelCriteria(db, { ws: ctx.ws, accountId, raw });
    const fit = await fitOf(db, accountId);
    expect(fit.met).toBe(7);
    expect(fit.label).toMatch(/^Meets 7 of 10/);
  });

  it("a 'met' with no card ids at all is stored as unknown", async () => {
    // @spec: docs/spec/AGENTS.md §0 rule 5 "Unknown is allowed; guessing is not"
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const a = await upsertAccount(db, ctx, { domain: "acme.example", name: "Acme", idempotencyId: idem("a") });
    const accountId = a.ok && a.data ? a.data.accountId : "";
    const raw = { results: Array.from({ length: 10 }, (_, i) => ({ criterion: i + 1, state: "met", card_ids: [] as string[] })) };
    await applyModelCriteria(db, { ws: ctx.ws, accountId, raw });
    expect((await fitOf(db, accountId)).met).toBe(0);
  });
});
