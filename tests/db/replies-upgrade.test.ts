// Database rung (BP-15, DB-109 upgrade fixture): the replies migration adds reply_drafts, the
// replies triage columns, the re-label guard, the in_sequence -> replied move and
// workspace_dnc.person_id. It upgrades a saved v12 database holding a captured reply (BP-03e)
// on an account without losing data, and the account guard keeps its earlier branches.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { schemaSecurityCheck } from "../../src/lib/db/schema-check";

const REPLIES = MIGRATIONS.find((m) => m.name.endsWith("_replies"));

test("the replies migration exists in BP-15's block (49-51, D203)", () => {
  assert.ok(REPLIES, "a migration named NNNN_replies exists");
  assert.ok(REPLIES!.version >= 49 && REPLIES!.version <= 51, `version ${REPLIES!.version}`);
});

test("v12 -> latest: a captured reply and its body survive; reply_drafts and the guards work", async () => {
  const c = await rawClient();
  try {
    await runMigrations(c, MIGRATIONS.filter((m) => m.version <= 12));
    const ws = (await c.query<{ id: string }>("insert into workspaces (name) values ('Fixture Co') returning id")).rows[0].id;
    await c.query("insert into memberships (workspace_id, user_id, role, status) values ($1, null, 'owner', 'active')", [ws]);
    const acc = (await c.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, 'fixture.example.com', 'Fixture') returning id", [ws])).rows[0].id;
    const reply = (
      await c.query<{ id: string }>(
        "insert into replies (workspace_id, account_id, gmail_message_id, thread_id, from_address, received_at) values ($1, $2, 'gm-1', 't-1', 'dana@fixture.example.com', now()) returning id",
        [ws, acc],
      )
    ).rows[0].id;
    await c.query("insert into reply_bodies (reply_id, workspace_id, body_text) values ($1, $2, 'Tell me more.')", [reply, ws]);

    const r = await runMigrations(c, MIGRATIONS);
    assert.ok(r.applied.includes(REPLIES!.version), `applied ${JSON.stringify(r.applied)}`);

    const kept = await c.query<{ status: string; intent: string | null; intent_by: string | null; body: string }>(
      "select r.status, r.intent, r.intent_by, b.body_text as body from replies r join reply_bodies b on b.reply_id = r.id",
    );
    assert.deepEqual(kept.rows, [{ status: "captured", intent: null, intent_by: null, body: "Tell me more." }]);

    await c.query("insert into reply_drafts (workspace_id, reply_id, status) values ($1, $2, 'draft')", [ws, reply]);
    // one live draft per reply
    await assert.rejects(c.query("insert into reply_drafts (workspace_id, reply_id, status) values ($1, $2, 'draft')", [ws, reply]));
    // a re-label never removes an opt-out
    await c.query("update replies set intent = 'unsubscribe' where id = $1", [reply]);
    await assert.rejects(c.query("update replies set intent = 'interested' where id = $1", [reply]));
    // the account guard kept BP-05a's own rules (a new account still starts in universe)
    await assert.rejects(c.query("insert into accounts (workspace_id, domain_norm, name, status) values ($1, 'other.example.com', 'Other', 'in_sequence')", [ws]));

    const check = await schemaSecurityCheck(c);
    assert.ok(check.ok, JSON.stringify(check));
  } finally {
    await c.close();
  }
});
