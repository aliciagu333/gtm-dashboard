// Database rung (BP-03e, D162): the mail tables are real Postgres rules — the sends state
// machine, unique send_key and Message-ID fixed at creation, the daily cap range, the reply
// trigger that stops unsent sends on the same thread or to the same sender, and an upgrade
// from the previous schema that keeps existing data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb, rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { schemaSecurityCheck } from "../../src/lib/db/schema-check";

async function seed(db: Awaited<ReturnType<typeof openMemoryDb>>) {
  const ws = (await db.raw.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
  const mb = (
    await db.raw.query<{ id: string }>(
      "insert into mailboxes (workspace_id, address, scopes_granted) values ($1, 'founder@example.com', array['a','b']) returning id",
      [ws],
    )
  ).rows[0].id;
  return { ws, mb };
}

async function addSend(db: Awaited<ReturnType<typeof openMemoryDb>>, ws: string, mb: string, key: string, extra: { to?: string; thread?: string | null; status?: string } = {}) {
  const r = await db.raw.query<{ id: string }>(
    `insert into sends (workspace_id, mailbox_id, kind, status, send_key, message_id, recipient, provider_thread_id)
     values ($1, $2, 'first_touch', $3, $4, $5, $6, $7) returning id`,
    [ws, mb, extra.status ?? "queued", key, `<gtm.${key}@example.com>`, extra.to ?? "dana@example.com", extra.thread ?? null],
  );
  return r.rows[0].id;
}

test("the mail tables exist with no secret-like or naive-timestamp columns", async () => {
  const db = await openMemoryDb();
  try {
    const r = await db.raw.query<{ table_name: string }>("select table_name from information_schema.tables where table_schema = 'public'");
    const have = new Set(r.rows.map((x) => x.table_name));
    for (const t of ["mailboxes", "sends", "reply_checks", "replies", "reply_bodies"]) assert.ok(have.has(t), `missing table ${t}`);
    const chk = await schemaSecurityCheck(db.raw);
    assert.deepEqual(chk.secretLike, []);
    assert.deepEqual(chk.withoutTz, []);
  } finally {
    await db.close();
  }
});

test("sends: unique send_key, Message-ID fixed at creation, only listed status moves", async () => {
  const db = await openMemoryDb();
  try {
    const { ws, mb } = await seed(db);
    const id = await addSend(db, ws, mb, "k1");
    await assert.rejects(() => addSend(db, ws, mb, "k1"), /duplicate|unique/i);
    await assert.rejects(() => db.raw.query("update sends set message_id = '<x@example.com>' where id = $1", [id]), /message_id/i);
    await db.raw.query("update sends set status = 'sending' where id = $1", [id]);
    await db.raw.query("update sends set status = 'send_unknown' where id = $1", [id]);
    await db.raw.query("update sends set status = 'sent', proof_source = 'sent_folder' where id = $1", [id]);
    await assert.rejects(() => db.raw.query("update sends set status = 'queued' where id = $1", [id]), /transition/i);
    const c = await addSend(db, ws, mb, "k2");
    await db.raw.query("update sends set status = 'cancelled', cancel_reason = 'reply' where id = $1", [c]);
    await assert.rejects(() => db.raw.query("update sends set status = 'sending' where id = $1", [c]), /transition/i);
    await assert.rejects(
      () => db.raw.query("insert into sends (workspace_id, mailbox_id, kind, status, send_key, message_id, recipient) values ($1,$2,'first_touch','bogus','k3','<k3@e.com>','a@b.com')", [ws, mb]),
      /check|violates/i,
    );
  } finally {
    await db.close();
  }
});

test("mailboxes: daily cap stays within 0–30 and an address is connected once", async () => {
  const db = await openMemoryDb();
  try {
    const { ws, mb } = await seed(db);
    await assert.rejects(() => db.raw.query("update mailboxes set daily_cap = 31 where id = $1", [mb]), /check|violates|above the ramp/i);
    await assert.rejects(
      () => db.raw.query("insert into mailboxes (workspace_id, address, scopes_granted) values ($1, 'FOUNDER@example.com', array['a'])", [ws]),
      /duplicate|unique/i,
    );
  } finally {
    await db.close();
  }
});

test("a human reply cancels unsent sends on its thread or to its sender; an auto-reply does not", async () => {
  const db = await openMemoryDb();
  try {
    const { ws, mb } = await seed(db);
    const sameThread = await addSend(db, ws, mb, "t1", { to: "lee@example.com", thread: "th-1" });
    const sameSender = await addSend(db, ws, mb, "t2", { to: "dana@example.com" });
    const other = await addSend(db, ws, mb, "t3", { to: "sam@example.com", thread: "th-9" });
    const insertReply = (from: string, thread: string, gid: string, auto: boolean) =>
      db.raw.query(
        `insert into replies (workspace_id, mailbox_id, gmail_message_id, thread_id, from_address, received_at, folder, is_auto_reply, source)
         values ($1, $2, $3, $4, $5, now(), 'inbox', $6, 'gmail_check')`,
        [ws, mb, gid, thread, from, auto],
      );
    await insertReply("sam@example.com", "th-9", "g-auto", true);
    await insertReply("Dana@Example.com", "th-1", "g-1", false);
    const st = async (id: string) => (await db.raw.query<{ status: string; cancel_reason: string | null }>("select status, cancel_reason from sends where id = $1", [id])).rows[0];
    assert.equal((await st(sameThread)).status, "cancelled");
    assert.equal((await st(sameThread)).cancel_reason, "reply");
    assert.equal((await st(sameSender)).status, "cancelled");
    assert.equal((await st(other)).status, "queued");
    await assert.rejects(() => insertReply("x@example.com", "th-2", "g-1", false), /duplicate|unique/i);
  } finally {
    await db.close();
  }
});

test("upgrading from the schema before the mail tables keeps existing data", async () => {
  const c = await rawClient();
  try {
    const idx = MIGRATIONS.findIndex((m) => m.name.endsWith("_mail"));
    assert.ok(idx > 0, "a *_mail migration exists");
    await runMigrations(c, MIGRATIONS.slice(0, idx));
    await c.query("insert into workspaces (name) values ('Lane')");
    await c.query("insert into settings_local (name, value) values ('tz', '\"America/Los_Angeles\"')");
    const r = await runMigrations(c, MIGRATIONS);
    assert.ok(r.applied.includes(MIGRATIONS[idx].version));
    const ws = await c.query<{ n: number }>("select count(*)::int as n from workspaces where name = 'Lane'");
    assert.equal(ws.rows[0].n, 1);
    const s = await c.query<{ value: string }>("select value::text as value from settings_local where name = 'tz'");
    assert.equal(s.rows[0].value, '"America/Los_Angeles"');
    const t = await c.query<{ n: number }>("select count(*)::int as n from information_schema.tables where table_name = 'sends'");
    assert.equal(t.rows[0].n, 1);
  } finally {
    await c.close();
  }
});
