// BP-08 performance (DB-13, DB-14, UI-92 re-test): the deck query stays fast on PGlite with a
// seeded 2,000-account workspace. Real elapsed time is allowed only in tests/perf (D144).
import { describe, expect, it } from "vitest";
import { openMemoryDb } from "../support/db";
import { seedDeck } from "../support/queue";
import { loadDeck } from "../../src/lib/queue/deck";

describe("BP-08 deck query at 2,000 accounts", () => {
  it("loads today's deck in under 500 ms", async () => {
    const db = await openMemoryDb();
    try {
      const { ws } = await seedDeck(db, 2000);
      const t = performance.now();
      const deck = await loadDeck(db, ws, { nowMs: Date.parse("2026-12-10T17:00:00Z") });
      const ms = performance.now() - t;
      expect(deck.cards.length).toBeGreaterThan(0);
      expect(ms).toBeLessThan(500);
    } finally {
      await db.close();
    }
  }, 180_000);
});
