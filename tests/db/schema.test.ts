// Database rung (node --test via tsx): the v1 core schema is correct and safe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { schemaSecurityCheck } from "../../src/lib/db/schema-check";

test("the v1 core tables all exist", async () => {
  const db = await openMemoryDb();
  try {
    const want = [
      "workspaces",
      "memberships",
      "audit_log",
      "audit_heads",
      "app_meta",
      "settings_local",
      "diagnostics",
      "idempotency_keys",
      "schema_version",
    ];
    const r = await db.raw.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_schema = 'public'",
    );
    const have = new Set(r.rows.map((x) => x.table_name));
    for (const t of want) assert.ok(have.has(t), `missing table ${t}`);
  } finally {
    await db.close();
  }
});

test("the schema holds no secret-like and no naive-timestamp columns", async () => {
  const db = await openMemoryDb();
  try {
    const chk = await schemaSecurityCheck(db.raw);
    assert.deepEqual(chk.secretLike, []);
    assert.deepEqual(chk.withoutTz, []);
    assert.equal(chk.ok, true);
  } finally {
    await db.close();
  }
});

test("tenant foreign keys restrict deletes", async () => {
  const db = await openMemoryDb();
  try {
    await assert.rejects(() => db.raw.query("delete from workspaces"));
  } finally {
    await db.close();
  }
});

test("exactly one active owner is seeded", async () => {
  const db = await openMemoryDb();
  try {
    const r = await db.raw.query<{ n: number }>(
      "select count(*)::int as n from memberships where role = 'owner' and status <> 'removed'",
    );
    assert.equal(r.rows[0].n, 1);
  } finally {
    await db.close();
  }
});
