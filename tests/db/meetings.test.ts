// BP-17 database rung: meeting_kits, meeting_outcomes and deals (DATA_MODEL §3d) with constraints.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { wsOf } from "../support/drafting";

test("meeting_kits, meeting_outcomes and deals exist with the BP-17 columns", async () => {
  const db = await openMemoryDb();
  try {
    const cols = async (t: string) => (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = $1", [t])).rows.map((r) => r.column_name);
    for (const c of ["meeting_id", "stage", "kind", "kit_version", "content", "partial"]) assert.ok((await cols("meeting_kits")).includes(c), `meeting_kits.${c}`);
    for (const c of ["meeting_id", "prefill", "confirmed", "confirmed_by", "next_step", "next_step_date", "ladder_rung", "close_reason", "edit_history"]) assert.ok((await cols("meeting_outcomes")).includes(c), `meeting_outcomes.${c}`);
    for (const c of ["account_id", "stage", "amount_est", "close_date", "close_date_changes", "lost_reason", "owner_user_id"]) assert.ok((await cols("deals")).includes(c), `deals.${c}`);
  } finally {
    await db.close();
  }
});

test("meeting_outcomes: confirmed needs a next step (with a date) or a close reason; ladder_rung is one of the five or none", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const mid = (await db.query<{ id: string }>("insert into meetings (workspace_id, starts_at, booking_source, external_id, status) values ($1, now(), 'manual', 'm-1', 'booked') returning id", [ws])).rows[0].id;
    await assert.rejects(db.query("insert into meeting_outcomes (workspace_id, meeting_id, confirmed, prefill, edit_history) values ($1, $2, true, '{}', '[]')", [ws, mid]));
    await assert.rejects(db.query("insert into meeting_outcomes (workspace_id, meeting_id, confirmed, prefill, edit_history, close_reason, ladder_rung) values ($1, $2, true, '{}', '[]', 'no_budget', 'rung_9')", [ws, mid]));
    await db.query("insert into meeting_outcomes (workspace_id, meeting_id, confirmed, prefill, edit_history, close_reason, ladder_rung) values ($1, $2, true, '{}', '[]', 'no_budget', 'none')", [ws, mid]);
  } finally {
    await db.close();
  }
});

test("meetings.status allows no_show (BP-17) besides booked, rescheduled, cancelled", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    await db.query("insert into meetings (workspace_id, starts_at, booking_source, external_id, status) values ($1, now(), 'manual', 'ns', 'no_show')", [ws]);
  } finally {
    await db.close();
  }
});
