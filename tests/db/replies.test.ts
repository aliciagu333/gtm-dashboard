// BP-15 database rung: reply_drafts (DATA_MODEL §3d), the replies triggers (GC-C1 stop, D169
// account guard, a re-label may add a suppression never remove one) and the reply-approval
// constraint (C: a reply approval is always single, with no batch; GC-A3). Runs under
// `pnpm test:db` (node --test via tsx).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { replyWorld, insertReply, stepStatus } from "../support/replies";

test("BP-15 creates reply_drafts linked to replies, with its body in message_bodies", async () => {
  const db = await openMemoryDb();
  try {
    const t = await db.query<{ table_name: string }>("select table_name from information_schema.tables where table_name = 'reply_drafts'");
    assert.equal(t.rows.length, 1);
    const cols = (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'reply_drafts'")).rows.map((r) => r.column_name);
    for (const c of ["id", "workspace_id", "reply_id", "status", "created_at"]) assert.ok(cols.includes(c), c);
    const mb = (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'message_bodies'")).rows.map((r) => r.column_name);
    assert.ok(mb.includes("reply_draft_id"));
    const w = await replyWorld(db);
    await assert.rejects(db.query("insert into reply_drafts (workspace_id, reply_id, status) values ($1, gen_random_uuid(), 'draft')", [w.ws]));
  } finally {
    await db.close();
  }
});

test("a reply approval is always single, never bulk or batched (GC-A3)", async () => {
  const db = await openMemoryDb();
  try {
    const w = await replyWorld(db);
    const replyId = await insertReply(db, w, { text: "Tell me more." });
    const draftId = (await db.query<{ id: string }>("insert into reply_drafts (workspace_id, reply_id, status) values ($1, $2, 'draft') returning id", [w.ws, replyId])).rows[0].id;
    await assert.rejects(
      db.query("insert into approvals (workspace_id, subject_type, subject_id, subject_version, method, content_hash) values ($1, 'reply', $2, 1, 'bulk', 'h1')", [w.ws, draftId]),
    );
    await assert.rejects(
      db.query("insert into approvals (workspace_id, subject_type, subject_id, subject_version, method, bulk_batch_id, content_hash) values ($1, 'reply', $2, 1, 'single', gen_random_uuid(), 'h2')", [w.ws, draftId]),
    );
  } finally {
    await db.close();
  }
});

test("a human reply insert cancels the account's unsent steps; an auto-reply never cancels", async () => {
  const db = await openMemoryDb();
  try {
    const w = await replyWorld(db);
    await insertReply(db, w, { text: "I'm away until Monday.", auto: true, autoReason: "auto-submitted" });
    assert.notEqual(await stepStatus(db, w.steps.scheduled), "cancelled");
    await insertReply(db, w, { text: "Happy to talk.", from: w.colleagueEmail, personId: w.colleagueId });
    assert.equal(await stepStatus(db, w.steps.scheduled), "cancelled");
    assert.equal(await stepStatus(db, w.steps.approved), "cancelled");
    assert.equal(await stepStatus(db, w.steps.sent), "sent");
  } finally {
    await db.close();
  }
});

test("account in_sequence -> replied only when a human reply row exists (D169)", async () => {
  const db = await openMemoryDb();
  try {
    const w = await replyWorld(db);
    await assert.rejects(db.query("update accounts set status = 'replied' where id = $1", [w.accountId]));
    await insertReply(db, w, { text: "Sure." });
    const st = (await db.query<{ status: string }>("select status from accounts where id = $1", [w.accountId])).rows[0].status;
    assert.equal(st, "replied");
  } finally {
    await db.close();
  }
});

test("a re-label may add a suppression, never remove one", async () => {
  const db = await openMemoryDb();
  try {
    const w = await replyWorld(db);
    const id = await insertReply(db, w, { text: "Unsubscribe" });
    await db.query("update replies set intent = 'unsubscribe', status = 'handled' where id = $1", [id]);
    await assert.rejects(db.query("update replies set intent = 'interested' where id = $1", [id]));
    await assert.rejects(db.query("update replies set intent = 'not_now' where id = $1", [id]));
    const ok = await insertReply(db, w, { text: "Maybe later." });
    await db.query("update replies set intent = 'not_now' where id = $1", [ok]);
    await db.query("update replies set intent = 'not_interested' where id = $1", [ok]);
  } finally {
    await db.close();
  }
});
