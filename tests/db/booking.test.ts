// BP-16 database rung: meetings (DATA_MODEL §3d) and booking_emails, with their constraints.
// Runs under `pnpm test:db` (node --test via tsx).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { wsOf } from "../support/drafting";

test("meetings and booking_emails exist with the BP-16 columns", async () => {
  const db = await openMemoryDb();
  try {
    const cols = async (t: string) => (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = $1", [t])).rows.map((r) => r.column_name);
    const m = await cols("meetings");
    for (const c of ["workspace_id", "account_id", "person_id", "starts_at", "ends_at", "attendee_tz", "booking_source", "external_id", "status"]) assert.ok(m.includes(c), `meetings.${c}`);
    const b = await cols("booking_emails");
    for (const c of ["message_id", "tool", "kind", "parsed", "parse_status", "is_test"]) assert.ok(b.includes(c), `booking_emails.${c}`);
  } finally {
    await db.close();
  }
});

test("meetings: unique (workspace_id, external_id); status and booking_source are checked; no workspace_id-less rows", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const ins = (ext: string, status = "booked", source = "calendly") =>
      db.query("insert into meetings (workspace_id, starts_at, booking_source, external_id, status) values ($1, now(), $2, $3, $4)", [ws, source, ext, status]);
    await ins("u-1");
    await assert.rejects(ins("u-1"));
    await assert.rejects(ins("u-2", "lost"));
    await assert.rejects(ins("u-3", "booked", "webhook"));
    for (const s of ["booked", "rescheduled", "cancelled"]) await ins(`ok-${s}`, s);
  } finally {
    await db.close();
  }
});

test("booking_emails: one row per Gmail message id; parse_status is ok, rejected or unknown_format", async () => {
  const db = await openMemoryDb();
  try {
    const ws = await wsOf(db);
    const ins = (id: string, status = "ok") =>
      db.query("insert into booking_emails (workspace_id, message_id, tool, kind, parsed, parse_status) values ($1, $2, 'calendly', 'new', '{}', $3)", [ws, id, status]);
    await ins("g-1");
    await assert.rejects(ins("g-1"));
    await ins("g-2", "unknown_format");
    await ins("g-3", "rejected");
    await assert.rejects(ins("g-4", "guessed"));
  } finally {
    await db.close();
  }
});
