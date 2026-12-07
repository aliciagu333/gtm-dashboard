// BP-18 database rung: no new tables (deals from BP-17, proof_items from BP-06); indexes for the
// board, deal stage and permission checks, and message_bodies.proof_ids for permission voiding.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { wsOf } from "../support/drafting";

test("deals.stage and proof_items.permission are checked; the board has an index on (workspace_id, stage)", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const acc = (await db.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, status) values ($1, 'x.example.com', 'opportunity') returning id", [ws])).rows[0].id;
    await assert.rejects(db.query("insert into deals (workspace_id, account_id, stage) values ($1, $2, 'negotiation')", [ws, acc]));
    await db.query("insert into deals (workspace_id, account_id, stage) values ($1, $2, 'evaluation')", [ws, acc]);
    const idx = await db.query<{ indexdef: string }>("select indexdef from pg_indexes where tablename = 'deals'");
    assert.ok(idx.rows.some((i) => /workspace_id/.test(i.indexdef) && /stage/.test(i.indexdef)), "index on deals (workspace_id, stage)");
    const perm = await db.query<{ def: string }>("select pg_get_constraintdef(c.oid) as def from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'proof_items' and c.contype = 'c'");
    assert.ok(perm.rows.some((c) => /named/.test(c.def) && /anonymized/.test(c.def) && /logo/.test(c.def)), "proof_items.permission in named / logo / anonymized / none");
    const cols = (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'message_bodies'")).rows.map((r) => r.column_name);
    assert.ok(cols.includes("proof_ids"), "message_bodies.proof_ids");
  } finally {
    await db.close();
  }
});
