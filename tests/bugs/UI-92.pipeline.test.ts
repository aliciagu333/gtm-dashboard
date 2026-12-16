// UI-92 re-test (BP-18): the board stays fast with a few hundred seeded deals. The data layer gets a
// share of the 2.5 s LCP budget, as UI-92.accounts.test.ts does: one board read of 300 deals with
// their slip flags finishes within 1.5 s in the test database.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf, T0 } from "../support/booking-seed";
import { loadBoard } from "@/lib/pipeline/board";

const BOARD_READ_MS = 1500;
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-92 pipeline at 300 deals", () => {
  // @spec: prompts/BP-18-pipeline-proof.md "UI-92 (the board stays fast with seeded deals; seed a few hundred)"
  it("the board with slip flags reads within the budget", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    await db.raw.query(
      `insert into accounts (workspace_id, domain_norm, name) select $1, 'd' || g || '.example.com', 'Deal ' || g from generate_series(1, 300) g`,
      [ws],
    );
    await db.raw.query(
      `insert into deals (workspace_id, account_id, stage, last_activity_at, close_date_changes)
       select $1, a.id, (array['discovery','qualified','evaluation','proposal'])[1 + (row_number() over () % 4)::int], now() - interval '20 days', 0
         from accounts a where a.workspace_id = $1`,
      [ws],
    );
    const start = performance.now();
    const b = await loadBoard(db, ws, { nowMs: T0 });
    const ms = performance.now() - start;
    expect(b.deals).toHaveLength(300);
    expect(ms).toBeLessThan(BOARD_READ_MS);
  });
});
