// BP-18 database rung: v58 closed-deal reason and the opportunity -> won/lost guard (DATA_MODEL §3d/§4, D169).
// Runs under `pnpm test:db` (node --test via tsx).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { wsOf } from "../support/booking-seed";

test("deals: a won deal needs a close reason; a lost deal keeps its reason", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const acc = (
      await db.raw.query<{ id: string }>(
        "insert into accounts (workspace_id, domain_norm, name) values ($1, 'acme.example.com', 'Acme') returning id",
        [ws],
      )
    ).rows[0].id;
    await assert.rejects(
      db.query(
        "insert into deals (workspace_id, account_id, stage) values ($1, $2, 'won')",
        [ws, acc],
      ),
    );
    await db.query(
      "insert into deals (workspace_id, account_id, stage, close_reason, closed_at) values ($1, $2, 'won', 'champion', now())",
      [ws, acc],
    );
  } finally {
    await db.close();
  }
});

test("account guard: opportunity -> won needs a status reason and a won deal with its reason", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const acc = (
      await db.raw.query<{ id: string }>(
        "insert into accounts (workspace_id, domain_norm, name) values ($1, 'beta.example.com', 'Beta') returning id",
        [ws],
      )
    ).rows[0].id;
    await db.raw.query("alter table accounts disable trigger user");
    await db.raw.query(
      "update accounts set status = 'opportunity' where id = $1",
      [acc],
    );
    await db.raw.query("alter table accounts enable trigger user");
    await assert.rejects(
      db.raw.query(
        "update accounts set status = 'won', status_reason = 'champion' where id = $1",
        [acc],
      ),
      /D169/,
    );
    await db.raw.query(
      "insert into deals (workspace_id, account_id, stage, close_reason) values ($1, $2, 'won', 'champion')",
      [ws, acc],
    );
    await assert.rejects(
      db.raw.query("update accounts set status = 'won' where id = $1", [acc]),
    );
    await db.raw.query(
      "update accounts set status = 'won', status_reason = 'champion' where id = $1",
      [acc],
    );
  } finally {
    await db.close();
  }
});
