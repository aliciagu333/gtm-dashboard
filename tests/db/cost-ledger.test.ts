// Database rung (BP-03d): migration v6 adds cost_ledger, workspaces.cost_cap_usd (default 3,
// D157) and jobs.period_ms, and upgrades an existing v5 database with its data intact (DB-102,
// DB-109). All instants are timestamptz and no column is secret-named (DB-60 / GC-G4).
import { test } from "node:test";
import assert from "node:assert/strict";
import { rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import { MIGRATIONS } from "../../src/lib/db/migrations";

test("v6 upgrades a v5 database: cost_ledger, cost_cap_usd default 3, jobs.period_ms", async () => {
  const c = await rawClient();
  try {
    const upTo5 = MIGRATIONS.filter((m) => m.version <= 5);
    assert.deepEqual((await runMigrations(c, upTo5)).applied, [1, 2, 3, 4, 5]);
    // Existing data from the previous prompt.
    await c.query("insert into workspaces (name) values ('Lane')");

    const r = await runMigrations(c, MIGRATIONS);
    assert.deepEqual(r.applied, [6]);
    assert.equal(r.readOnly, false);

    // cost_ledger exists and is empty.
    const t = await c.query<{ n: number }>("select count(*)::int as n from cost_ledger");
    assert.equal(t.rows[0].n, 0);

    // Existing workspace backfilled to the $3 default cap.
    const w = await c.query<{ cost_cap_usd: string }>("select cost_cap_usd from workspaces limit 1");
    assert.equal(Number(w.rows[0].cost_cap_usd), 3);

    // jobs gained period_ms.
    const col = await c.query<{ n: number }>(
      "select count(*)::int as n from information_schema.columns where table_name = 'jobs' and column_name = 'period_ms'",
    );
    assert.equal(col.rows[0].n, 1);
  } finally {
    await c.close();
  }
});

test("cost_ledger has no secret-named column and every instant is timestamptz (DB-60/GC-G4)", async () => {
  const c = await rawClient();
  try {
    await runMigrations(c, MIGRATIONS);
    const cols = await c.query<{ column_name: string; data_type: string }>(
      "select column_name, data_type from information_schema.columns where table_name = 'cost_ledger'",
    );
    for (const col of cols.rows) {
      assert.ok(!/key|secret|token|password/i.test(col.column_name), `secret-named column: ${col.column_name}`);
      if (/_at$/.test(col.column_name)) {
        assert.equal(col.data_type, "timestamp with time zone", `${col.column_name} must be timestamptz`);
      }
    }
  } finally {
    await c.close();
  }
});
