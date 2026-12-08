// Database rung (BP-26, D590): migration v76 upgrades a saved database from before it (BP-03e's
// mail tables with BP-16's booking on top) without losing data. A Gmail mailbox stays Gmail, a
// sent email keeps its ids under the provider-neutral names, a captured reply gets the same id as
// provider_message_id, and the Gmail checkpoint is untouched. Then the new tables take rows.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { schemaSecurityCheck } from "../../src/lib/db/schema-check";

const V76 = MIGRATIONS.find((m) => m.name === "0076_sending_extras");

test("the sending-extras migration is v76 with a stable name", () => {
  assert.ok(V76, "a migration named 0076_sending_extras exists");
  assert.equal(V76!.version, 76);
});

test("v52 -> latest: mailbox, sends, replies and the Gmail checkpoint survive under the provider-neutral names", async () => {
  const c = await rawClient();
  try {
    await runMigrations(c, MIGRATIONS.filter((m) => m.version < 76));
    const ws = (await c.query<{ id: string }>("insert into workspaces (name) values ('Fixture Co') returning id")).rows[0].id;
    const mb = (await c.query<{ id: string }>("insert into mailboxes (workspace_id, address, paused_reason) values ($1, 'founder@example.com', 'needs_sign_in') returning id", [ws])).rows[0].id;
    const send = (
      await c.query<{ id: string }>(
        `insert into sends (workspace_id, mailbox_id, kind, status, send_key, message_id, recipient, gmail_message_id, thread_id, proof_source)
         values ($1, $2, 'first_touch', 'sent', 'k1', '<k1@example.com>', 'dana@example.com', 'm18f01', 't28f01', 'sent_folder') returning id`,
        [ws, mb],
      )
    ).rows[0].id;
    await c.query(
      `insert into replies (workspace_id, mailbox_id, send_id, gmail_message_id, thread_id, from_address, received_at, folder, is_auto_reply, source)
       values ($1, $2, $3, 'm18f02', 't28f01', 'dana@example.com', now(), 'inbox', true, 'gmail_check')`,
      [ws, mb, send],
    );
    await c.query("insert into reply_checks (workspace_id, kind, mailbox_id, history_id, checked_at) values ($1, 'gmail', $2, '1001', now())", [ws, mb]);

    const r = await runMigrations(c, MIGRATIONS);
    assert.ok(r.applied.includes(76), `applied ${JSON.stringify(r.applied)}`);

    const m = await c.query<{ p: string; paused: string }>("select mail_provider as p, paused_reason as paused from mailboxes");
    assert.deepEqual(m.rows, [{ p: "gmail", paused: "needs_sign_in" }]);
    const s = await c.query<{ pm: string; pt: string; st: string }>("select provider_message_id as pm, provider_thread_id as pt, status as st from sends");
    assert.deepEqual(s.rows, [{ pm: "m18f01", pt: "t28f01", st: "sent" }]);
    const rp = await c.query<{ pm: string }>("select provider_message_id as pm from replies");
    assert.deepEqual(rp.rows, [{ pm: "m18f02" }]);
    const rc = await c.query<{ k: string; h: string; d: string | null }>("select kind as k, history_id as h, delta_link as d from reply_checks");
    assert.deepEqual(rc.rows, [{ k: "gmail", h: "1001", d: null }]);

    // The new pieces take rows on the upgraded database.
    await c.query("update mailboxes set paused_reason = 'disconnected' where id = $1", [mb]);
    await c.query("insert into track_items (workspace_id, track, item_key) values ($1, 'events', 'pick_one_event')", [ws]);
    await c.query("insert into tasks (workspace_id, kind, due_at, source_ref) values ($1, 'not_now', now() + interval '30 days', 'reply:x')", [ws]);
    // A reply written with only the new name keeps the old column in step (BP-03e readers).
    await c.query(
      `insert into replies (workspace_id, mailbox_id, provider_message_id, thread_id, from_address, received_at, is_auto_reply, source)
       values ($1, $2, 'AAMk1', 'conv1', 'lee@example.com', now(), true, 'outlook_check')`,
      [ws, mb],
    );
    const both = await c.query<{ g: string }>("select gmail_message_id as g from replies where provider_message_id = 'AAMk1'");
    assert.deepEqual(both.rows, [{ g: "AAMk1" }]);

    const check = await schemaSecurityCheck(c);
    assert.ok(check.ok, JSON.stringify(check));
  } finally {
    await c.close();
  }
});
