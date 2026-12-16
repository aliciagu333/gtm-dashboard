// BP-13 database rung (tests-first, tests-ahead draft): the migrations BP-13 adds (D470) and the
// suppression data rules (DATA_MODEL §3d, §5, §8; GC-D3, GC-D4, GC-C3). Runs under `pnpm test:db`
// (node --test via tsx; relative imports only).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { seedMailbox, seedPerson, seedSends, seedSteps, T0, DAY } from "../support/optout";

test("BP-13 migration: sends.bounce_kind (hard/soft) and sends.bounced_at exist; other kinds are refused", async () => {
  const db = await openMemoryDb();
  try {
    const cols = await db.query<{ column_name: string }>(
      "select column_name from information_schema.columns where table_name = 'sends' and column_name in ('bounce_kind','bounced_at')",
    );
    assert.deepEqual(cols.rows.map((r) => r.column_name).sort(), ["bounce_kind", "bounced_at"]);
    const { mailboxId } = await seedMailbox(db);
    const [s] = await seedSends(db, mailboxId, 1, T0 - DAY);
    await db.query("update sends set bounce_kind = 'hard', bounced_at = now() where id = $1", [s.id]);
    await db.query("update sends set bounce_kind = 'soft' where id = $1", [s.id]);
    await assert.rejects(db.query("update sends set bounce_kind = 'delivered' where id = $1", [s.id]));
  } finally {
    await db.close();
  }
});

test("people.email_status accepts 'invalid', and invalid is forever (GC-C3)", async () => {
  const db = await openMemoryDb();
  try {
    const p = await seedPerson(db);
    await db.query("update people set email_status = 'invalid' where id = $1", [p.personId]);
    await assert.rejects(db.query("update people set email_status = 'valid' where id = $1", [p.personId]));
    await assert.rejects(db.query("update people set email_status = 'founder_confirmed' where id = $1", [p.personId]));
  } finally {
    await db.close();
  }
});

test("settings_local can hold restore_hold (D470); suppression_global has no workspace_id (GC-D1)", async () => {
  const db = await openMemoryDb();
  try {
    await db.query("insert into settings_local (name, value) values ('restore_hold', $1::jsonb)", [JSON.stringify({ backupAtMs: T0 })]);
    const r = await db.query<{ n: number }>("select count(*)::int as n from information_schema.columns where table_name = 'suppression_global' and column_name = 'workspace_id'");
    assert.equal(Number(r.rows[0].n), 0);
    const tables = await db.query<{ table_name: string }>(
      "select table_name from information_schema.tables where table_name in ('suppression_global','opt_out_events','workspace_dnc','health_events','reply_checks')",
    );
    assert.deepEqual(tables.rows.map((x) => x.table_name).sort(), ["health_events", "opt_out_events", "reply_checks", "suppression_global", "workspace_dnc"]);
  } finally {
    await db.close();
  }
});

test("suppression_global refuses DELETE, UPDATE and TRUNCATE for every role (GC-D4, DB-25)", async () => {
  const db = await openMemoryDb();
  try {
    await db.query("insert into suppression_global (email_hash, domain_hash, reason, first_seen_at) values (repeat('e', 64), repeat('d', 64), 'reply_opt_out', now())");
    await assert.rejects(db.query("delete from suppression_global"));
    await assert.rejects(db.query("update suppression_global set reason = 'import'"));
    await assert.rejects(db.query("truncate suppression_global"));
    const r = await db.query<{ n: number }>("select count(*)::int as n from suppression_global");
    assert.equal(Number(r.rows[0].n), 1);
  } finally {
    await db.close();
  }
});

test("opt_out_events: confirm_due_at is 48 h after received_at; the row cannot be deleted (GC-D5)", async () => {
  const db = await openMemoryDb();
  try {
    const p = await seedPerson(db);
    const ev = await db.query<{ hours: number }>(
      "insert into opt_out_events (workspace_id, person_id, source, received_at) values ($1, $2, 'reply', now()) returning extract(epoch from (confirm_due_at - received_at)) / 3600 as hours",
      [p.ws, p.personId],
    );
    assert.equal(Number(ev.rows[0].hours), 48);
    await assert.rejects(db.query("delete from opt_out_events"));
  } finally {
    await db.close();
  }
});

test("a step for a suppressed person cannot be inserted (GC-D3: draft insert fails)", async () => {
  const db = await openMemoryDb();
  try {
    const p = await seedPerson(db);
    await seedSteps(db, p, ["draft"]); // control: allowed before the opt-out
    await db.query(
      "insert into opt_out_events (workspace_id, person_id, source, received_at) values ($1, $2, 'reply', now())",
      [p.ws, p.personId],
    ); // T: calls suppress() (DATA_MODEL §3d)
    await assert.rejects(seedSteps(db, p, ["draft"]));
  } finally {
    await db.close();
  }
});
