// UI-07 (BP-08): going Back and pressing the same key on a card already skipped returns the typed
// error `already_reviewed`; there is still exactly one review_actions row.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedDeck } from "../support/queue";
import { ownerCtx, T0 } from "../support/drafting";
import { loadDeck, recordVerdict } from "@/lib/queue/deck";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-07 a stale page cannot act twice", () => {
  it("the second skip of the same card is already_reviewed", async () => {
    db = await openMemoryDb();
    const { ws } = await seedDeck(db, 2);
    const stale = (await loadDeck(db, ws, { nowMs: T0 })).cards[0];
    expect((await recordVerdict(db, ownerCtx(ws), { itemId: stale.id, version: stale.version, verdict: "skip", reason: "other" })).ok).toBe(true);
    const r = await recordVerdict(db, ownerCtx(ws), { itemId: stale.id, version: stale.version, verdict: "skip", reason: "other" });
    expect(r).toMatchObject({ ok: false, code: "already_reviewed" });
    expect((await db.query("select * from review_actions")).rows).toHaveLength(1);
  });
});
