// BP-14 database rung: linkedin_actions (DATA_MODEL §3c, LINKEDIN_HELPER "Log", D490), the li_
// columns on BP-04b's user_settings (D174), their constraints, and the upgrade fixture for a
// database created before BP-14 (BP-01a, DB-102). Runs under `pnpm test:db` (node --test via tsx).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb, rawClient } from "../support/db";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { runMigrations } from "../../src/lib/db/migrate";
import { seedLinkedIn } from "../support/linkedin";

async function columns(db: { query: <T>(s: string, p?: unknown[]) => Promise<{ rows: T[] }> }, table: string): Promise<string[]> {
  const r = await db.query<{ c: string }>("select column_name as c from information_schema.columns where table_name = $1 order by column_name", [table]);
  return r.rows.map((x) => x.c);
}

test("linkedin_actions has the LINKEDIN_HELPER Log columns: internal ids, message hash, action, method, extension version, daily count, consent", async () => {
  const db = await openMemoryDb();
  try {
    const cols = await columns(db, "linkedin_actions");
    for (const c of ["id", "workspace_id", "created_at", "step_id", "person_id", "message_hash", "action", "method", "extension_version", "daily_count", "consent_version", "consent_at"]) {
      assert.ok(cols.includes(c), `linkedin_actions.${c} missing (has: ${cols.join(", ")})`);
    }
  } finally {
    await db.close();
  }
});

test("linkedin_actions never holds LinkedIn data: no page content, profile fields, URNs, thread ids, receipts, replies or screenshots", async () => {
  const db = await openMemoryDb();
  try {
    const cols = await columns(db, "linkedin_actions");
    assert.ok(cols.length > 0, "linkedin_actions exists");
    for (const c of cols) {
      assert.doesNotMatch(c, /content|page|profile|urn|thread|receipt|reply|screenshot|body|text|headline|url|score|confidence|probability/i, `forbidden column ${c}`);
    }
  } finally {
    await db.close();
  }
});

test("action is one of copied, opened, pasted, marked_sent, skipped; method one of copy_open, extension, manual", async () => {
  const db = await openMemoryDb();
  try {
    const s = await seedLinkedIn(db);
    const ins = (action: string, method: string) =>
      db.query("insert into linkedin_actions (workspace_id, step_id, person_id, message_hash, action, method) values ($1, $2, $3, $4, $5, $6)", [
        s.ws,
        s.liSteps[0],
        s.personId,
        "a".repeat(64),
        action,
        method,
      ]);
    for (const a of ["copied", "opened", "pasted", "marked_sent", "skipped"]) await ins(a, a === "pasted" ? "extension" : "copy_open");
    await assert.rejects(ins("sent", "copy_open"));
    await assert.rejects(ins("clicked", "copy_open"));
    await assert.rejects(ins("copied", "browser_agent"));
    // The hash is a SHA-256 hex digest, never the text itself.
    await assert.rejects(
      db.query("insert into linkedin_actions (workspace_id, step_id, person_id, message_hash, action, method) values ($1, $2, $3, $4, 'copied', 'copy_open')", [s.ws, s.liSteps[0], s.personId, "Hi Dana, I emailed"]),
    );
  } finally {
    await db.close();
  }
});

test("linkedin_actions is append-only (a log): update and delete are refused", async () => {
  const db = await openMemoryDb();
  try {
    const s = await seedLinkedIn(db);
    await db.query("insert into linkedin_actions (workspace_id, step_id, person_id, message_hash, action, method) values ($1, $2, $3, $4, 'copied', 'copy_open')", [
      s.ws,
      s.liSteps[0],
      s.personId,
      "b".repeat(64),
    ]);
    await assert.rejects(db.query("update linkedin_actions set action = 'marked_sent'"));
    await assert.rejects(db.query("delete from linkedin_actions"));
  } finally {
    await db.close();
  }
});

test("user_settings: li_notice_accepted_at and li_notice_version (null = off by default), li_daily_cap default 15 within 0–30", async () => {
  const db = await openMemoryDb();
  try {
    await seedLinkedIn(db);
    const cols = await columns(db, "user_settings");
    for (const c of ["li_notice_accepted_at", "li_notice_version", "li_daily_cap"]) assert.ok(cols.includes(c), `user_settings.${c} missing`);
    const r = await db.query<{ at: unknown; v: unknown; cap: number }>("select li_notice_accepted_at as at, li_notice_version as v, li_daily_cap as cap from user_settings");
    assert.ok(r.rows.length >= 1);
    assert.equal(r.rows[0].at, null);
    assert.equal(r.rows[0].v, null);
    assert.equal(Number(r.rows[0].cap), 15);
    await db.query("update user_settings set li_daily_cap = 0");
    await db.query("update user_settings set li_daily_cap = 30");
    await assert.rejects(db.query("update user_settings set li_daily_cap = 31"));
    await assert.rejects(db.query("update user_settings set li_daily_cap = -1"));
    // Consent comes with its version: an accepted time without a version is refused.
    await assert.rejects(db.query("update user_settings set li_notice_accepted_at = now(), li_notice_version = null"));
  } finally {
    await db.close();
  }
});

test("upgrade fixture: a database from before BP-14 upgrades with assisted paste off and the default cap (DB-102)", async () => {
  const first = MIGRATIONS.find((m) => /create table (if not exists )?linkedin_actions/i.test(m.sql));
  assert.ok(first, "BP-14's migration creates linkedin_actions");
  const client = await rawClient();
  await runMigrations(client, MIGRATIONS.filter((m) => m.version < first.version));
  const w = await client.query<{ id: string }>("insert into workspaces (name) values ('Old workspace') returning id");
  const m = await client.query<{ id: string }>("insert into memberships (workspace_id, user_id, role, status) values ($1, null, 'owner', 'active') returning id", [w.rows[0].id]);
  const n = await client.query<{ n: number }>("select count(*)::int as n from user_settings");
  if (n.rows[0].n === 0) await client.query("insert into user_settings (workspace_id, membership_id) values ($1, $2)", [w.rows[0].id, m.rows[0].id]);
  const r = await runMigrations(client, MIGRATIONS);
  assert.equal(r.failed, undefined);
  assert.equal(r.readOnly, false);
  const us = await client.query<{ at: unknown; cap: number }>("select li_notice_accepted_at as at, li_daily_cap as cap from user_settings");
  assert.equal(us.rows.length, 1);
  assert.equal(us.rows[0].at, null);
  assert.equal(Number(us.rows[0].cap), 15);
  const la = await client.query<{ n: number }>("select count(*)::int as n from linkedin_actions");
  assert.equal(la.rows[0].n, 0);
});
