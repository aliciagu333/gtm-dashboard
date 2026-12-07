// AI-29: every batch outcome is handled and nothing stays pending: succeeded is stored,
// expired and errored-server are re-queued, invalid-request is flagged. A new batch shape needs
// a synchronous dry run first; a pending item past the 6 h SLA falls back to a sync re-queue.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, ZONE, wsId } from "../support/cost";
import { submitBatch, recordDryRun, applyBatchResults, requeueOverdue, BATCH_SLA_MS } from "@/lib/cost/batch";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function submit(d: Db, ws: string, accounts: string[]) {
  const r = await submitBatch(d, {
    ws, kind: "research", shapeKey: "shape-a", nowMs: T0, zone: ZONE,
    items: accounts.map((a) => ({ accountRef: a, worstUsd: 0.05 })),
    send: async () => "batch_z",
  });
  if (!r.ok) throw new Error(`refused: ${r.message}`);
  return new Map(r.items.map((i) => [i.accountRef, i.customId]));
}

const pending = async (d: Db) =>
  (await d.query<{ n: number }>("select count(*)::int as n from batch_items where status = 'pending'")).rows[0].n;

describe("AI-29 batch partial outcomes", () => {
  it("a new batch shape is refused until one request ran synchronously", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    let sent = 0;
    const r = await submitBatch(db, {
      ws, kind: "research", shapeKey: "never-tried", nowMs: T0, zone: ZONE,
      items: [{ accountRef: "a", worstUsd: 0.01 }],
      send: async () => { sent++; return "b"; },
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("dry_run_needed");
    expect(sent).toBe(0);
  });

  it("all four result types: stored, re-queued, flagged; none pending", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await recordDryRun(db, { ws, shapeKey: "shape-a", nowMs: T0 });
    const ids = await submit(db, ws, ["ok", "server", "invalid", "late", "cancel"]);
    const out = await applyBatchResults(db, ws, [
      { custom_id: ids.get("ok")!, result: { type: "succeeded", message: { model: "claude-haiku-5-5", usage: { input_tokens: 5, output_tokens: 5 }, content: [{ type: "text", text: "done" }] } } },
      { custom_id: ids.get("server")!, result: { type: "errored", error: { type: "error", error: { type: "api_error", message: "internal" } } } },
      { custom_id: ids.get("invalid")!, result: { type: "errored", error: { type: "error", error: { type: "invalid_request_error", message: "bad param" } } } },
      { custom_id: ids.get("late")!, result: { type: "expired" } },
      { custom_id: ids.get("cancel")!, result: { type: "canceled" } },
    ], { nowMs: T0 });
    expect(out.stored.map((s) => s.accountRef)).toEqual(["ok"]);
    expect([...out.requeued].sort()).toEqual(["cancel", "late", "server"]);
    expect(out.flagged).toEqual(["invalid"]);
    expect(await pending(db)).toBe(0);
  });

  it("a pending item past the 6 h SLA is re-queued for a synchronous run", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await recordDryRun(db, { ws, shapeKey: "shape-a", nowMs: T0 });
    await submit(db, ws, ["slow"]);
    expect(BATCH_SLA_MS).toBe(6 * 60 * 60 * 1000);
    expect(await requeueOverdue(db, ws, { nowMs: T0 + BATCH_SLA_MS - 1 })).toEqual([]);
    expect(await requeueOverdue(db, ws, { nowMs: T0 + BATCH_SLA_MS + 1 })).toEqual(["slow"]);
    expect(await pending(db)).toBe(0);
  });
});
