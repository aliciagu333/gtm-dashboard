// BP-19 database rung: lessons and lesson_decisions (DATA_MODEL §3e), stage_rules.effective_from
// (D543), and sequences.skeleton_id / arm_prob / canary (D541), with their checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { wsOf } from "../support/drafting";

const cols = async (db: Awaited<ReturnType<typeof openMemoryDb>>, t: string) =>
  (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = $1", [t])).rows.map((r) => r.column_name);
const checks = async (db: Awaited<ReturnType<typeof openMemoryDb>>, t: string) =>
  (await db.query<{ def: string }>("select pg_get_constraintdef(c.oid) as def from pg_constraint c join pg_class r on r.oid = c.conrelid where r.relname = $1 and c.contype = 'c'", [t])).rows.map((r) => r.def);

test("lessons and lesson_decisions exist with the DATA_MODEL columns and checked verdict, status and decision", async () => {
  const db = await openMemoryDb();
  try {
    const l = await cols(db, "lessons");
    for (const c of ["workspace_id", "statement", "n", "period_start", "period_end", "metric", "verdict", "is_judgment", "change", "status"]) assert.ok(l.includes(c), `lessons.${c}`);
    const d = await cols(db, "lesson_decisions");
    for (const c of ["workspace_id", "lesson_id", "decision", "decided_by", "at"]) assert.ok(d.includes(c), `lesson_decisions.${c}`);
    const lc = (await checks(db, "lessons")).join(" ");
    for (const v of ["too_early", "directional", "lesson"]) assert.match(lc, new RegExp(v), `lessons.verdict allows ${v}`);
    for (const v of ["canary", "kept", "undone", "rolled_back"]) assert.match(lc, new RegExp(v), `lessons.status allows ${v}`);
    assert.match((await checks(db, "lesson_decisions")).join(" "), /keep.*undo|undo.*keep/, "lesson_decisions.decision in keep / undo");
    const ws = await wsOf(db);
    await assert.rejects(db.query("insert into lessons (workspace_id, statement, n, metric, verdict, is_judgment, status) values ($1, 'x', 5, 'm', 'confident', false, 'canary')", [ws]));
    await assert.rejects(db.query("insert into lessons (workspace_id, statement, n, metric, verdict, is_judgment, status) values ($1, 'x', -1, 'm', 'lesson', false, 'canary')", [ws]));
  } finally {
    await db.close();
  }
});

test("stage_rules.effective_from exists; sequences carry skeleton_id, arm_prob in (0, 1] and canary", async () => {
  const db = await openMemoryDb();
  try {
    assert.ok((await cols(db, "stage_rules")).includes("effective_from"), "stage_rules.effective_from");
    const s = await cols(db, "sequences");
    for (const c of ["skeleton_id", "arm_prob", "canary"]) assert.ok(s.includes(c), `sequences.${c}`);
    const sc = (await checks(db, "sequences")).join(" ");
    assert.match(sc, /arm_prob/, "a check on sequences.arm_prob");
    const ws = await wsOf(db);
    const acc = (await db.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, status) values ($1, 'arm.example.com', 'queued') returning id", [ws])).rows[0].id;
    await assert.rejects(db.query("insert into sequences (workspace_id, account_id, version, status, skeleton_id, arm_prob) values ($1, $2, 1, 'draft', 'A', 1.5)", [ws, acc]));
    await assert.rejects(db.query("insert into sequences (workspace_id, account_id, version, status, skeleton_id, arm_prob) values ($1, $2, 1, 'draft', 'A', 0)", [ws, acc]));
  } finally {
    await db.close();
  }
});
