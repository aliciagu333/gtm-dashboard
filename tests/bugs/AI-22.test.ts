// AI-22: a batch must reserve its WHOLE worst-case cost at submission (a batch can bill up to
// 24h later and may exceed workspace spend limits). A batch whose worst case exceeds the cap is
// refused. Reservations for a batch that ends up errored/expired/canceled are released (not
// billed), so the freed budget is available again.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { reserveBatch, release, spentTodayUsd } from "@/lib/cost/reservation";

const DAY = "2026-12-06";
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const WS = async (d: Db) => (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;

describe("AI-22 batch reserves its whole worst case at submit", () => {
  it("a batch with a $8 worst case is refused under a $5 cap", async () => {
    db = await openMemoryDb();
    const ws = await WS(db);
    const r = await reserveBatch(db, { ws, day: DAY, kind: "research", worstCaseUsd: 8, capUsd: 5 });
    expect(r.ok).toBe(false);
    expect(await spentTodayUsd(db, ws, DAY)).toBe(0);
  });

  it("a batch within the cap reserves the whole worst case up front", async () => {
    db = await openMemoryDb();
    const ws = await WS(db);
    const r = await reserveBatch(db, { ws, day: DAY, kind: "research", worstCaseUsd: 4, capUsd: 5 });
    expect(r.ok).toBe(true);
    expect(await spentTodayUsd(db, ws, DAY)).toBeCloseTo(4, 6);
  });

  it("releasing an errored/expired/canceled batch frees its reservation", async () => {
    db = await openMemoryDb();
    const ws = await WS(db);
    const r = await reserveBatch(db, { ws, day: DAY, kind: "research", worstCaseUsd: 4, capUsd: 5 });
    expect(r.ok).toBe(true);
    await release(db, r.reservationId!);
    expect(await spentTodayUsd(db, ws, DAY)).toBe(0);
  });
});
