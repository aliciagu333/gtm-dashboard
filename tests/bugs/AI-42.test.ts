// AI-42 (home BP-05a, re-tested BP-06): same-name companies never merge, and one company's
// evidence never attaches to another.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, daysAgo, idem, insertClaim, insertSource, withStage } from "../support/research-engine";
import { upsertAccount } from "@/lib/research/accounts";
import { applyModelCriteria, fitOf } from "@/lib/research/rubric";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-42 entity resolution", () => {
  it("two 'Delta' accounts with different domains stay separate, and Delta Air's card never counts for Delta Robotics", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-42 proof test
    db = await openMemoryDb();
    const ctx = await withStage(db, "seed");
    const robo = await upsertAccount(db, ctx, { domain: "delta-robotics.example", name: "Delta", idempotencyId: idem("a") });
    const air = await upsertAccount(db, ctx, { domain: "delta-air.example", name: "Delta", idempotencyId: idem("a") });
    const roboId = robo.ok && robo.data ? robo.data.accountId : "";
    const airId = air.ok && air.data ? air.data.accountId : "";
    expect(roboId).not.toBe(airId);
    expect(await count(db, "select 1 from accounts")).toBe(2);

    const src = await insertSource(db, ctx.ws, { url: "https://delta-air.example/news/fleet", published_at: daysAgo(3), snapshot_text: "Delta Air adds forty new aircraft to its fleet this year." });
    const card = await insertClaim(db, ctx.ws, src, { subject: "delta-air.example", quote: "Delta Air adds forty new aircraft to its fleet" });
    const raw = { results: Array.from({ length: 10 }, (_, i) => ({ criterion: i + 1, state: i === 0 ? "met" : "unknown", card_ids: i === 0 ? [card] : [] })) };
    await applyModelCriteria(db, { ws: ctx.ws, accountId: roboId, raw });
    expect((await fitOf(db, roboId)).met).toBe(0);
    expect(await count(db, "select 1 from criterion_checks where account_id = $1 and claim_id = $2", [roboId, card])).toBe(0);
  });
});
