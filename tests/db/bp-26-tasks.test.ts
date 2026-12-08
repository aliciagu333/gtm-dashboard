// BP-26 database rung (tests-first, tests-ahead draft): the migrations D590 adds, with constraints
// (DATA_MODEL §3c/§3d): tasks (unique kind + source_ref), track_items, mailboxes.mail_provider,
// provider-neutral send columns (CC-10: gmail_message_id / thread_id are gone), reply_checks kind
// outlook carrying a delta link, and tasks.draft_id (D595). Every constraint test first writes a
// VALID row, so it cannot pass merely because a table is missing (BUILD_LESSONS, BP-04b).
// Runs under `pnpm test:db` (node --test via tsx; relative imports only).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb, type Db } from "../support/db";
import { T0, DAY, TS, seedAccount } from "../support/bp26";

async function columns(db: Db, table: string): Promise<string[]> {
  const r = await db.query<{ c: string }>("select column_name as c from information_schema.columns where table_name = $1", [table]);
  return r.rows.map((x) => x.c);
}

async function withDb(fn: (db: Db) => Promise<void>): Promise<void> {
  const db = await openMemoryDb();
  try {
    await fn(db);
  } finally {
    await db.close();
  }
}

test("tasks: DATA_MODEL columns, the five kinds only, and unique (kind, source_ref) so a re-run never doubles a task", async () => {
  await withDb(async (db) => {
    const cols = await columns(db, "tasks");
    for (const c of ["id", "workspace_id", "kind", "account_id", "person_id", "due_at", "status", "source_ref", "draft_id", "created_at"]) assert.ok(cols.includes(c), c);
    const w = await seedAccount(db);
    const ins = (kind: string, ref: string) =>
      db.query(`insert into tasks (workspace_id, kind, account_id, person_id, due_at, status, source_ref) values ($1, $2, $3, $4, ${TS(5)}, 'open', $6)`, [w.ws, kind, w.accountId, w.people[0].id, T0 + 30 * DAY, ref]);
    for (const kind of ["not_now", "no_show_slots", "ooo_delegate", "referral", "re_engage"]) await ins(kind, `ref-${kind}`);
    await assert.rejects(ins("not_now", "ref-not_now"), /unique|duplicate/i);
    await ins("no_show_slots", "ref-not_now"); // same ref, other kind: fine
    await assert.rejects(ins("follow_up", "ref-x"));
    await assert.rejects(db.query(`insert into tasks (workspace_id, kind, due_at, status) values ($1, 'referral', ${TS(2)}, 'open')`, [w.ws, T0]));
  });
});

test("track_items: track, item key, done_at and next step; one row per (track, item)", async () => {
  await withDb(async (db) => {
    const cols = await columns(db, "track_items");
    for (const c of ["track", "item_key", "done_at", "next_step"]) assert.ok(cols.includes(c), c);
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    await db.query("insert into track_items (workspace_id, track, item_key, next_step) values ($1, 'warm_intros', 'list_10_people', 'Ask two customers for an intro')", [ws]);
    await assert.rejects(db.query("insert into track_items (workspace_id, track, item_key, next_step) values ($1, 'warm_intros', 'list_10_people', 'again')", [ws]));
    await assert.rejects(db.query("insert into track_items (workspace_id, track, item_key, next_step) values ($1, 'cold_calls', 'x', 'y')", [ws]));
  });
});

test("mailboxes.mail_provider defaults to gmail and allows only gmail or outlook", async () => {
  await withDb(async (db) => {
    await db.query("insert into mailboxes (address) values ('founder@example.com')");
    const r = await db.query<{ p: string }>("select mail_provider as p from mailboxes where address = 'founder@example.com'");
    assert.equal(r.rows[0].p, "gmail");
    await db.query("insert into mailboxes (address, mail_provider) values ('founder@outlook.example', 'outlook')");
    await assert.rejects(db.query("insert into mailboxes (address, mail_provider) values ('x@yahoo.example', 'yahoo')"));
  });
});

test("sends are provider-neutral: provider_message_id and provider_thread_id replace gmail_message_id and thread_id (CC-10)", async () => {
  await withDb(async (db) => {
    const cols = await columns(db, "sends");
    assert.ok(cols.includes("provider_message_id"));
    assert.ok(cols.includes("provider_thread_id"));
    assert.ok(cols.includes("message_id"), "our Message-ID fixed at creation stays");
    assert.ok(!cols.includes("gmail_message_id"));
    assert.ok(!cols.includes("thread_id"));
  });
});

test("reply_checks accepts kind outlook with Graph's delta link; other kinds are refused", async () => {
  await withDb(async (db) => {
    assert.ok((await columns(db, "reply_checks")).includes("delta_link"));
    const mb = (await db.query<{ id: string }>("insert into mailboxes (address, mail_provider) values ('founder@outlook.example', 'outlook') returning id")).rows[0].id;
    await db.query(
      `insert into reply_checks (mailbox_id, kind, delta_link, checked_at) values ($1, 'outlook', 'https://graph.microsoft.com/v1.0/me/mailFolders(''inbox'')/messages/delta?$deltatoken=abc', ${TS(2)})`,
      [mb, T0],
    );
    await assert.rejects(db.query(`insert into reply_checks (mailbox_id, kind, checked_at) values ($1, 'imap', ${TS(2)})`, [mb, T0]));
  });
});
