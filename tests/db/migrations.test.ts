// Database rung: the migration runner is forward-only, run-once, transactional and safe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import type { Migration } from "../../src/lib/db/migrations";

const m1: Migration = { version: 1, name: "0001_box", sql: "create table box(id int primary key, v text); insert into box values (1,'a');" };
const m2: Migration = { version: 2, name: "0002_tag", sql: "alter table box add column tag text; update box set tag='t';" };

test("applies pending migrations once and is a no-op on re-run", async () => {
  const c = await rawClient();
  try {
    assert.deepEqual((await runMigrations(c, [m1, m2])).applied, [1, 2]);
    assert.deepEqual((await runMigrations(c, [m1, m2])).applied, []);
  } finally {
    await c.close();
  }
});

test("calls beforeMigrate before each pending migration", async () => {
  const c = await rawClient();
  try {
    const seen: number[] = [];
    await runMigrations(c, [m1, m2], { beforeMigrate: (v) => { seen.push(v); } });
    assert.deepEqual(seen, [1, 2]);
  } finally {
    await c.close();
  }
});

test("opens read-only when the database is newer than the code", async () => {
  const c = await rawClient();
  try {
    await runMigrations(c, [m1, m2]);
    const r = await runMigrations(c, [m1]);
    assert.equal(r.readOnly, true);
    assert.equal(r.reason, "schema_newer");
  } finally {
    await c.close();
  }
});

test("rolls a failing migration back and keeps the previous schema", async () => {
  const c = await rawClient();
  try {
    await runMigrations(c, [m1, m2]);
    const bad: Migration = { version: 3, name: "0003_bad", sql: "alter table box add column tag2 text; insert into box values (1,'dup');" };
    const r = await runMigrations(c, [m1, m2, bad]);
    assert.equal(r.failed?.version, 3);
    const col = await c.query<{ n: number }>(
      "select count(*)::int as n from information_schema.columns where table_name='box' and column_name='tag2'",
    );
    assert.equal(col.rows[0].n, 0);
    const rows = await c.query<{ n: number }>("select count(*)::int as n from box");
    assert.equal(rows.rows[0].n, 1);
  } finally {
    await c.close();
  }
});

test("refuses a migration edited after it was applied", async () => {
  const c = await rawClient();
  try {
    await runMigrations(c, [m1]);
    await assert.rejects(() => runMigrations(c, [{ ...m1, sql: m1.sql + " -- edited" }]));
  } finally {
    await c.close();
  }
});
