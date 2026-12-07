// Database rung (BP-03d): the cost_ledger migration upgrades a saved v5 database (the BP-03a
// schema with real rows in it) without losing data, gives existing workspaces the $3 default
// cap, and keeps the schema rules (timestamptz only, no secret-named column).
import { test } from "node:test";
import assert from "node:assert/strict";
import { rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { schemaSecurityCheck } from "../../src/lib/db/schema-check";

test("v5 -> latest: rows survive, workspaces get the $3 cap, ledger and batch tables exist", async () => {
  const c = await rawClient();
  try {
    const v5 = MIGRATIONS.filter((m) => m.version <= 5);
    await runMigrations(c, v5);
    const ws = (await c.query<{ id: string }>("insert into workspaces (name) values ('Fixture Co') returning id")).rows[0].id;
    await c.query(
      "insert into agent_runs (workspace_id, job_type, trace_id, model, prompt_version, request_id, status, cost_usd) values ($1,'researcher','tr_fixture','claude-haiku-5-5','v1','req_fixture','done',0.0123)",
      [ws],
    );
    await c.query(
      "insert into jobs (workspace_id, kind, idempotency_key, run_after) values ($1,'research','k1','2026-12-07T15:00:00Z')",
      [ws],
    );

    const r = await runMigrations(c, MIGRATIONS);
    assert.ok(r.applied.includes(6), `applied ${JSON.stringify(r.applied)}`);

    const cap = await c.query<{ c: string }>("select cost_cap_usd as c from workspaces where id = $1", [ws]);
    assert.equal(Number(cap.rows[0].c), 3);
    const run = await c.query<{ cost_usd: string; request_id: string }>("select cost_usd, request_id from agent_runs");
    assert.equal(run.rows.length, 1);
    assert.equal(Number(run.rows[0].cost_usd), 0.0123);
    const jobs = await c.query<{ n: number }>("select count(*)::int as n from jobs");
    assert.equal(jobs.rows[0].n, 1);

    for (const t of ["cost_ledger", "bulk_runs", "batch_items", "batch_shapes", "scheduled_heartbeats"]) {
      const e = await c.query<{ n: number }>("select count(*)::int as n from information_schema.tables where table_name = $1", [t]);
      assert.equal(e.rows[0].n, 1, `missing table ${t}`);
    }
    const check = await schemaSecurityCheck(c);
    assert.ok(check.ok, JSON.stringify(check));
  } finally {
    await c.close();
  }
});

test("cost_ledger refuses a negative amount and an unknown status", async () => {
  const c = await rawClient();
  try {
    await runMigrations(c, MIGRATIONS);
    const ws = (await c.query<{ id: string }>("insert into workspaces (name) values ('W') returning id")).rows[0].id;
    await assert.rejects(
      c.query("insert into cost_ledger (workspace_id, day, job_kind, status, reserved_usd, price_version) values ($1,'2026-12-07','research','reserved',-1,'2026-12-06')", [ws]),
    );
    await assert.rejects(
      c.query("insert into cost_ledger (workspace_id, day, job_kind, status, reserved_usd, price_version) values ($1,'2026-12-07','research','spent',1,'2026-12-06')", [ws]),
    );
  } finally {
    await c.close();
  }
});
