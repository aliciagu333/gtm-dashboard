// AI-28: batch results are matched by custom_id through a table that carries workspace_id,
// never by order. custom_id is a short opaque id matching ^[A-Za-z0-9_-]{1,64}$.
import { describe, expect, it, afterEach } from "vitest";
import fc from "fast-check";
import { openMemoryDb, type Db } from "../support/db";
import { T0, ZONE, wsId } from "../support/cost";
import { CUSTOM_ID_RE, newCustomId, submitBatch, recordDryRun, applyBatchResults } from "@/lib/cost/batch";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-28 batch results land on their own account", () => {
  it("the custom_id generator always matches the API's regex (property)", () => {
    fc.assert(
      fc.property(fc.array(fc.double({ min: 0, max: 0.9999999, noNaN: true }), { minLength: 64, maxLength: 64 }), (rs) => {
        let i = 0;
        const id = newCustomId(() => rs[i++ % rs.length]);
        return CUSTOM_ID_RE.test(id) && id.length <= 64;
      }),
    );
    expect(CUSTOM_ID_RE.test("acct:1")).toBe(false);
    expect(CUSTOM_ID_RE.test("x".repeat(65))).toBe(false);
  });

  it("shuffled results each land on their own account", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await recordDryRun(db, { ws, shapeKey: "s1", nowMs: T0 });
    const r = await submitBatch(db, {
      ws, kind: "research", shapeKey: "s1", nowMs: T0, zone: ZONE,
      items: ["acme", "globex", "initech", "umbrella"].map((a) => ({ accountRef: a, worstUsd: 0.01 })),
      send: async () => "batch_x",
    });
    if (!r.ok) throw new Error("refused");
    const byAccount = new Map(r.items.map((i) => [i.accountRef, i.customId]));
    const shuffled = ["umbrella", "acme", "initech", "globex"].map((a) => ({
      custom_id: byAccount.get(a)!,
      result: {
        type: "succeeded" as const,
        message: { model: "claude-haiku-5-5", usage: { input_tokens: 10, output_tokens: 1 }, content: [{ type: "text", text: `about ${a}` }] },
      },
    }));
    const out = await applyBatchResults(db, ws, shuffled, { nowMs: T0 });
    expect(out.stored.map((s) => [s.accountRef, s.text]).sort()).toEqual([
      ["acme", "about acme"], ["globex", "about globex"], ["initech", "about initech"], ["umbrella", "about umbrella"],
    ]);
  });

  it("a result for another workspace's custom_id is ignored", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await recordDryRun(db, { ws, shapeKey: "s1", nowMs: T0 });
    const r = await submitBatch(db, {
      ws, kind: "research", shapeKey: "s1", nowMs: T0, zone: ZONE,
      items: [{ accountRef: "acme", worstUsd: 0.01 }],
      send: async () => "batch_y",
    });
    if (!r.ok) throw new Error("refused");
    const other = (await db.query<{ id: string }>("insert into workspaces (name) values ('Other') returning id")).rows[0].id;
    const out = await applyBatchResults(db, other, [
      { custom_id: r.items[0].customId, result: { type: "succeeded", message: { model: "claude-haiku-5-5", usage: { input_tokens: 1, output_tokens: 1 }, content: [] } } },
    ], { nowMs: T0 });
    expect(out.stored).toEqual([]);
    expect(out.unknown).toEqual([r.items[0].customId]);
  });
});
