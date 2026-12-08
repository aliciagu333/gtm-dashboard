// BP-09 database rung: approvals, bulk_batches and notifications_outbox (DATA_MODEL §3c/§3e,
// D410) with their constraints and triggers. Runs under `pnpm test:db` (node --test via tsx).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence, FOUNDER_EMAIL } from "../support/approval";
import { approveSequence } from "../../src/lib/approval/approve";

test("BP-09 creates approvals, bulk_batches and notifications_outbox with the D410 columns", async () => {
  const db = await openMemoryDb();
  try {
    const cols = async (t: string) =>
      (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = $1", [t])).rows.map((r) => r.column_name);
    const a = await cols("approvals");
    for (const c of ["subject_type", "subject_id", "subject_version", "approver_id", "method", "bulk_batch_id", "content_hash", "rule_version", "undone_at", "void_reason"]) assert.ok(a.includes(c), `approvals.${c}`);
    const b = await cols("bulk_batches");
    for (const c of ["summary", "held_back", "status"]) assert.ok(b.includes(c), `bulk_batches.${c}`);
    const n = await cols("notifications_outbox");
    for (const c of ["type", "channel", "recipient", "payload", "read_at", "sent_at"]) assert.ok(n.includes(c), `notifications_outbox.${c}`);
    const tables = await db.query<{ table_name: string }>("select table_name from information_schema.tables where table_name in ('notifications', 'notifications_out')");
    assert.deepEqual(tables.rows, [], "the spec's name is notifications_outbox (CC-10)");
  } finally {
    await db.close();
  }
});

test("approvals: unique (subject_type, subject_id, content_hash) among rows not undone; inserts only through the approval functions", async () => {
  const db = await openMemoryDb();
  try {
    const s = await seedSequence(db);
    const r = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    assert.equal(r.ok, true);
    const row = (await db.query<Record<string, unknown>>("select * from approvals")).rows[0];
    // A copy of a live approval is refused (unique among rows not undone, and no direct insert).
    await assert.rejects(
      db.query(
        "insert into approvals (workspace_id, subject_type, subject_id, subject_version, method, content_hash, rule_version) values ($1, 'sequence', $2, 1, 'single', $3, 'v1')",
        [s.ws, s.sequenceId, row.content_hash],
      ),
    );
    const idx = await db.query<{ indexdef: string }>("select indexdef from pg_indexes where tablename = 'approvals' and indexdef ilike '%unique%'");
    assert.ok(
      idx.rows.some((i) => /subject_type/.test(i.indexdef) && /content_hash/.test(i.indexdef) && /undone_at IS NULL/i.test(i.indexdef)),
      "partial unique index on (subject_type, subject_id, content_hash) where undone_at is null",
    );
    // An approval is never deleted, and its hash never changes.
    await assert.rejects(db.query("delete from approvals"));
    await assert.rejects(db.query("update approvals set content_hash = 'x'"));
  } finally {
    await db.close();
  }
});

test("a reply approval is always single, never in a batch (GC-A3)", async () => {
  const db = await openMemoryDb();
  try {
    const checks = await db.query<{ def: string }>(
      "select pg_get_constraintdef(c.oid) as def from pg_constraint c join pg_class t on t.oid = c.conrelid where t.relname = 'approvals' and c.contype = 'c'",
    );
    assert.ok(
      checks.rows.some((c) => /reply/.test(c.def) && /bulk_batch_id/.test(c.def)),
      "a check constraint ties subject_type 'reply' to bulk_batch_id null and method single",
    );
  } finally {
    await db.close();
  }
});

test("notifications_outbox: an email_self row can never address anyone in people (D116)", async () => {
  const db = await openMemoryDb();
  try {
    const s = await seedSequence(db);
    const prospect = (await db.query<{ email: string }>("select email from people where id = $1", [s.personId])).rows[0].email;
    await assert.rejects(
      db.query("insert into notifications_outbox (workspace_id, type, channel, recipient, payload) values ($1, 'approval', 'email_self', $2, '{}')", [s.ws, prospect]),
    );
    await assert.rejects(
      db.query("insert into notifications_outbox (workspace_id, type, channel, recipient, payload) values ($1, 'approval', 'email_self', $2, '{}')", [s.ws, prospect.toUpperCase()]),
    );
    await db.query("insert into notifications_outbox (workspace_id, type, channel, recipient, payload) values ($1, 'approval', 'email_self', $2, '{}')", [s.ws, FOUNDER_EMAIL]);
    await assert.rejects(
      db.query("insert into notifications_outbox (workspace_id, type, channel, recipient, payload) values ($1, 'approval', 'sms', $2, '{}')", [s.ws, FOUNDER_EMAIL]),
      "channel is in_app, browser or email_self",
    );
  } finally {
    await db.close();
  }
});

test("account trigger: approved → awaiting_owner only by Undo before the first send, edit or regenerate (D410)", async () => {
  const db = await openMemoryDb();
  try {
    const s = await seedSequence(db);
    await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
    const hist = await db.query("select 1 from account_status_history where account_id = $1 and \"to\" = 'approved'", [s.accountId]);
    assert.equal(hist.rows.length, 1, "the approval writes one history row");
    // With the approval still live, a raw move back is refused: only Undo/void paths may do it.
    await assert.rejects(db.query("update accounts set status = 'awaiting_owner' where id = $1", [s.accountId]));
  } finally {
    await db.close();
  }
});
