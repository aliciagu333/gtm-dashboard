// BP-08 database rung: review_actions (DATA_MODEL §3c) and the key settings in user_settings (D400).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { seedDeck } from "../support/queue";

test("review_actions exists with verdict, reason_code, edit_diff, seconds, opened_evidence", async () => {
  const db = await openMemoryDb();
  try {
    const cols = await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'review_actions'");
    const names = cols.rows.map((c) => c.column_name);
    for (const c of ["workspace_id", "verdict", "reason_code", "edit_diff", "seconds", "opened_evidence", "subject_id", "subject_version"]) {
      assert.ok(names.includes(c), `review_actions.${c}`);
    }
  } finally {
    await db.close();
  }
});

test("a skip without a reason is rejected by a constraint", async () => {
  const db = await openMemoryDb();
  try {
    const { ws, ids } = await seedDeck(db, 1);
    await assert.rejects(
      db.query("insert into review_actions (workspace_id, verdict, subject_id, subject_version) values ($1, 'skip', $2, 1)", [ws, ids[0].stepId]),
    );
    await db.query("insert into review_actions (workspace_id, verdict, reason_code, subject_id, subject_version) values ($1, 'skip', 'other', $2, 1)", [ws, ids[0].stepId]);
  } finally {
    await db.close();
  }
});

test("one verdict per subject version (already_reviewed is also a constraint)", async () => {
  const db = await openMemoryDb();
  try {
    const { ws, ids } = await seedDeck(db, 1);
    await db.query("insert into review_actions (workspace_id, verdict, reason_code, subject_id, subject_version) values ($1, 'skip', 'other', $2, 1)", [ws, ids[0].stepId]);
    await assert.rejects(db.query("insert into review_actions (workspace_id, verdict, reason_code, subject_id, subject_version) values ($1, 'skip', 'other', $2, 1)", [ws, ids[0].stepId]));
  } finally {
    await db.close();
  }
});

test("user_settings holds shortcut on/off and remaps", async () => {
  const db = await openMemoryDb();
  try {
    const cols = await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'user_settings'");
    const names = cols.rows.map((c) => c.column_name);
    assert.ok(names.includes("shortcuts_enabled"), "user_settings.shortcuts_enabled");
    assert.ok(names.includes("key_remaps"), "user_settings.key_remaps");
  } finally {
    await db.close();
  }
});
