// Database rung (BP-08, D401): the review-queue migration adds review_actions and the shortcut
// on/off + nudge seen columns to user_settings. It upgrades a saved v12 database (the workspace and
// Owner, whose user_settings row BP-04b creates) without losing data; shortcuts start on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { schemaSecurityCheck } from "../../src/lib/db/schema-check";

const REVIEW = MIGRATIONS.find((m) => m.name.endsWith("_review_queue"));

test("the review-queue migration exists in BP-08's block (22-24, D203)", () => {
  assert.ok(REVIEW, "a migration named NNNN_review_queue exists");
  assert.ok(REVIEW!.version >= 22 && REVIEW!.version <= 24, `version ${REVIEW!.version}`);
});

test("v12 -> latest: workspace, Owner and key remaps survive; shortcuts on, nudge unseen; review_actions guards", async () => {
  const c = await rawClient();
  try {
    await runMigrations(c, MIGRATIONS.filter((m) => m.version <= 12));
    const ws = (await c.query<{ id: string }>("insert into workspaces (name) values ('Fixture Co') returning id")).rows[0].id;
    await c.query("insert into memberships (workspace_id, user_id, role, status) values ($1, null, 'owner', 'active')", [ws]);
    await c.query(`update user_settings set key_remaps = '{"skip":"x"}'::jsonb`);

    const r = await runMigrations(c, MIGRATIONS);
    assert.ok(r.applied.includes(REVIEW!.version), `applied ${JSON.stringify(r.applied)}`);

    const u = await c.query<{ k: unknown; on: boolean; seen: string | null }>("select key_remaps as k, shortcuts_enabled as on, nudge_seen_until::text as seen from user_settings");
    assert.deepEqual(u.rows, [{ k: { skip: "x" }, on: true, seen: null }]);
    assert.equal((await c.query("select * from workspaces where name = 'Fixture Co'")).rows.length, 1);

    const subject = "00000000-0000-4000-8000-000000000001";
    await assert.rejects(c.query("insert into review_actions (workspace_id, verdict, subject_id, subject_version) values ($1, 'skip', $2, 1)", [ws, subject]));
    await c.query("insert into review_actions (workspace_id, verdict, reason_code, subject_id, subject_version) values ($1, 'skip', 'other', $2, 1)", [ws, subject]);
    await assert.rejects(c.query("insert into review_actions (workspace_id, verdict, subject_id, subject_version) values ($1, 'later', $2, 1)", [ws, subject]));
    await c.query("insert into review_actions (workspace_id, verdict, subject_id, subject_version) values ($1, 'later', $2, 2)", [ws, subject]);

    const check = await schemaSecurityCheck(c);
    assert.ok(check.ok, JSON.stringify(check));
  } finally {
    await c.close();
  }
});
