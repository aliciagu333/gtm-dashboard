// BP-17 database rung: meeting_kits, meeting_outcomes and deals (DATA_MODEL §3d) with constraints.
// Runs under `pnpm test:db` (node --test via tsx).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { wsOf } from "../support/booking-seed";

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

test("meeting_outcomes: confirmed needs a next step with a date or a close reason; ladder_rung is a rung or none", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const mid = (await db.query<{ id: string }>("insert into meetings (workspace_id, starts_at, booking_source, external_id, status) values ($1, now(), 'manual', 'm-1', 'booked') returning id", [ws])).rows[0].id;
    await assert.rejects(db.query("insert into meeting_outcomes (workspace_id, meeting_id, confirmed) values ($1, $2, true)", [ws, mid]));
    await assert.rejects(db.query("insert into meeting_outcomes (workspace_id, meeting_id, confirmed, next_step) values ($1, $2, true, 'Call')", [ws, mid]));
    await assert.rejects(db.query("insert into meeting_outcomes (workspace_id, meeting_id, confirmed, close_reason, ladder_rung) values ($1, $2, true, 'no_budget', 'rung_9')", [ws, mid]));
    await db.query("insert into meeting_outcomes (workspace_id, meeting_id, confirmed, close_reason, ladder_rung) values ($1, $2, true, 'no_budget', 'none')", [ws, mid]);
  } finally {
    await db.close();
  }
});

test("deals: one open deal per account; a lost deal needs its reason", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const acc = (await db.raw.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, 'acme.example.com', 'Acme') returning id", [ws])).rows[0].id;
    await db.query("insert into deals (workspace_id, account_id, stage) values ($1, $2, 'qualified')", [ws, acc]);
    await assert.rejects(db.query("insert into deals (workspace_id, account_id, stage) values ($1, $2, 'proposal')", [ws, acc]));
    await assert.rejects(db.query("insert into deals (workspace_id, account_id, stage) values ($1, $2, 'lost')", [ws, acc]));
    await db.query("insert into deals (workspace_id, account_id, stage, lost_reason) values ($1, $2, 'lost', 'timing')", [ws, acc]);
  } finally {
    await db.close();
  }
});
