// BP-30 database rung: call_consents, meeting_recordings (no raw text column), rehearsal_sessions and
// rehearsal_turns (D631, D632), with their checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";

test("call_consents and meeting_recordings: kinds, sha-256, a consent per recording and no text column", async () => {
  const db = await openMemoryDb();
  try {
    const cols = async (t: string) => (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = $1", [t])).rows.map((r) => r.column_name);
    for (const c of ["meeting_id", "confirmed_at", "script_version"]) assert.ok((await cols("call_consents")).includes(c), `call_consents.${c}`);
    const rec = await cols("meeting_recordings");
    for (const c of ["meeting_id", "kind", "name", "size", "sha256", "stored_at", "consent_id"]) assert.ok(rec.includes(c), `meeting_recordings.${c}`);
    for (const banned of ["text", "body", "transcript", "content", "raw"]) assert.ok(!rec.includes(banned), `meeting_recordings has no ${banned} column`);
    const nn = (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'meeting_recordings' and is_nullable = 'NO'")).rows.map((r) => r.column_name);
    assert.ok(nn.includes("consent_id"), "meeting_recordings.consent_id is not null");
    const checks = (await db.query<{ def: string }>("select pg_get_constraintdef(c.oid) as def from pg_constraint c join pg_class r on r.oid = c.conrelid where r.relname = 'meeting_recordings' and c.contype = 'c'")).rows.map((r) => r.def).join(" ");
    assert.match(checks, /transcript/);
    assert.match(checks, /media/);
    for (const c of ["account_id", "kit_version", "started_at"]) assert.ok((await cols("rehearsal_sessions")).includes(c), `rehearsal_sessions.${c}`);
    for (const c of ["session_id", "speaker", "text"]) assert.ok((await cols("rehearsal_turns")).includes(c), `rehearsal_turns.${c}`);
  } finally {
    await db.close();
  }
});
