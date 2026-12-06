// AI-21: the daily cost cap is reserved in the ledger BEFORE every call (an atomic
// insert-where-under-cap), never checked after the spend. A $0.30/call loop under a $1 cap
// makes exactly 3 calls; the 4th is refused before the HTTP call. Two calls racing for the
// last cent: at most one wins and nothing is spent past the cap.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { reserve, reserveAndCall, spentTodayUsd } from "@/lib/cost/reservation";

const DAY = "2026-12-06";
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const WS = async (d: Db) => (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;

describe("AI-21 cap reserved before the call", () => {
  it("a $0.30/call loop under a $1 cap makes exactly 3 calls; the 4th never reaches HTTP", async () => {
    db = await openMemoryDb();
    const ws = await WS(db);
    let httpCalls = 0;
    let made = 0;
    for (let i = 0; i < 10; i++) {
      const out = await reserveAndCall(
        db,
        { ws, day: DAY, kind: "research", amountUsd: 0.3, capUsd: 1 },
        async () => {
          httpCalls++;
          return { costUsd: 0.3 };
        },
      );
      if (out.capped) break;
      made++;
    }
    expect(made).toBe(3);
    expect(httpCalls).toBe(3);
    const spent = await spentTodayUsd(db, ws, DAY);
    expect(spent).toBeCloseTo(0.9, 6);
    expect(spent).toBeLessThanOrEqual(1);
  });

  it("two reservations racing for the last cent: exactly one wins, total stays at the cap", async () => {
    db = await openMemoryDb();
    const ws = await WS(db);
    await reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.7, capUsd: 1 });
    const [a, b] = await Promise.all([
      reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.3, capUsd: 1 }),
      reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.3, capUsd: 1 }),
    ]);
    expect([a, b].filter((r) => r.ok).length).toBe(1);
    const spent = await spentTodayUsd(db, ws, DAY);
    expect(spent).toBeCloseTo(1.0, 6);
    expect(spent).toBeLessThanOrEqual(1);
  });

  it("when each reservation needs more than the remaining budget, at most one runs", async () => {
    db = await openMemoryDb();
    const ws = await WS(db);
    await reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.8, capUsd: 1 });
    const [a, b] = await Promise.all([
      reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.3, capUsd: 1 }),
      reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.3, capUsd: 1 }),
    ]);
    expect([a, b].filter((r) => r.ok).length).toBeLessThanOrEqual(1);
    expect(await spentTodayUsd(db, ws, DAY)).toBeLessThanOrEqual(1);
  });
});
