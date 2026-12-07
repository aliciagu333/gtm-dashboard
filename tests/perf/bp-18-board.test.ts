// UI-92 (re-test at BP-18): the pipeline board reads 200 deals (and 2,000) within budget. Real
// elapsed time is allowed here only (D144).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { seedDealsDirect } from "../support/pipeline";
import { loadPipeline } from "@/lib/pipeline/board";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-92 board read budget", () => {
  it("2,000 deals load in under 500 ms after warm-up", async () => {
    db = await openMemoryDb();
    const ws = await seedDealsDirect(db, 2000);
    const nowMs = Date.now();
    await loadPipeline(db, ws, { nowMs });
    const t = performance.now();
    const p = await loadPipeline(db, ws, { nowMs });
    expect(performance.now() - t).toBeLessThan(500);
    expect(p.columns.reduce((n, c) => n + c.count, 0)).toBe(2000);
  }, 120_000);
});
