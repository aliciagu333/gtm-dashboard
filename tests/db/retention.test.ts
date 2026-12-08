// BP-29 database rung: saved_views with its checks (D620) and people.first_collected_at, which the
// purge clock uses and nothing may reset (D623).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { wsOf, seedPerson, T0, DAY } from "../support/later";

test("saved_views: name 1-60, kind research / drafts, filters JSON", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const cols = (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'saved_views'")).rows.map((r) => r.column_name);
    for (const c of ["workspace_id", "owner_user_id", "name", "kind", "filters", "sort"]) assert.ok(cols.includes(c), `saved_views.${c}`);
    const ins = (name: string, kind: string) =>
      db.query("insert into saved_views (workspace_id, name, kind, filters, sort) values ($1, $2, $3, '{}'::jsonb, '{}'::jsonb)", [ws, name, kind]);
    await ins("ok", "research");
    await ins("ok2", "sequences");
    await assert.rejects(ins("", "research"));
    await assert.rejects(ins("x".repeat(61), "research"));
    await assert.rejects(ins("bad", "sends"));
  } finally {
    await db.close();
  }
});

test("people.first_collected_at is set once: an update that moves it is refused", async () => {
  const db = await openMemoryDb();
  try {
    const p = await seedPerson(db, { firstCollectedMs: T0 - 400 * DAY });
    await assert.rejects(db.query("update people set first_collected_at = now() where id = $1", [p.personId]));
    await db.query("update people set title = 'VP Support' where id = $1", [p.personId]);
  } finally {
    await db.close();
  }
});
