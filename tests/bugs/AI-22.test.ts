// AI-22: a batch reserves its whole worst-case cost at submission. Cap $5 and a batch whose
// worst case is $8: submission is refused (nothing reserved, nothing sent). Errored, expired
// and canceled requests are not billed, so their reservation is released.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, ZONE, wsId, capTo, ledgerTotal } from "../support/cost";

import { submitBatch, recordDryRun, applyBatchResults } from "@/lib/cost/batch";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const items = (n: number, usd: number) => Array.from({ length: n }, (_, i) => ({ accountRef: `acct_${i}`, worstUsd: usd }));

describe("AI-22 batches reserve their whole estimate at submit", () => {
  it("cap $5, batch worst case $8: refused, nothing reserved, nothing sent", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await capTo(db, ws, 5);
    await recordDryRun(db, { ws, shapeKey: "research-v1", nowMs: T0 });
    let sent = 0;
    const r = await submitBatch(db, {
      ws, kind: "research", shapeKey: "research-v1", items: items(8, 1), nowMs: T0, zone: ZONE,
      send: async () => { sent++; return "batch_1"; },
    });
    expect(r.ok).toBe(false);
    expect(sent).toBe(0);
    expect(await ledgerTotal(db, ws)).toBe(0);
  });

  it("a batch that fits reserves the whole worst case before it is sent", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await capTo(db, ws, 5);
    await recordDryRun(db, { ws, shapeKey: "research-v1", nowMs: T0 });
    let reservedAtSend = -1;
    const r = await submitBatch(db, {
      ws, kind: "research", shapeKey: "research-v1", items: items(4, 1), nowMs: T0, zone: ZONE,
      send: async () => { reservedAtSend = await ledgerTotal(db!, ws); return "batch_2"; },
    });
    expect(r.ok).toBe(true);
    expect(reservedAtSend).toBeCloseTo(4, 6);
  });

  it("errored, expired and canceled items release their reservation", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await capTo(db, ws, 5);
    await recordDryRun(db, { ws, shapeKey: "research-v1", nowMs: T0 });
    const r = await submitBatch(db, {
      ws, kind: "research", shapeKey: "research-v1", items: items(3, 1), nowMs: T0, zone: ZONE,
      send: async () => "batch_3",
    });
    if (!r.ok) throw new Error("submit refused");
    const [a, b, c] = r.items;
    await applyBatchResults(db, ws, [
      { custom_id: a.customId, result: { type: "errored", error: { type: "error", error: { type: "api_error", message: "x" } } } },
      { custom_id: b.customId, result: { type: "expired" } },
      { custom_id: c.customId, result: { type: "canceled" } },
    ], { nowMs: T0 });
    expect(await ledgerTotal(db, ws)).toBe(0);
  });
});
