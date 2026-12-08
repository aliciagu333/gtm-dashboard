// BP-33 database rung: signoff_shares (no token or password columns) and signoff_decisions.recorded_by
// (D660); workspaces.agency_managed and signoff_logged_at; the hidden-categories setting refuses the
// unhideable ones.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";

test("signoff_shares has no token or password column; signoff_decisions.recorded_by is guest or owner_on_behalf", async () => {
  const db = await openMemoryDb();
  try {
    const cols = async (t: string) => (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = $1", [t])).rows.map((r) => r.column_name);
    const s = await cols("signoff_shares");
    for (const c of ["file_id", "guest_email", "expires_at", "revoked_at", "created_by"]) assert.ok(s.includes(c), `signoff_shares.${c}`);
    for (const c of s) assert.ok(!/token|password|secret/.test(c), `signoff_shares.${c} must not hold a secret`);
    assert.equal((await cols("signoff_links")).length, 0, "signoff_links is gone (D660)");
    const d = await cols("signoff_decisions");
    for (const c of ["item", "verdict", "note", "recorded_by"]) assert.ok(d.includes(c), `signoff_decisions.${c}`);
    const checks = (await db.query<{ def: string }>("select pg_get_constraintdef(c.oid) as def from pg_constraint c join pg_class r on r.oid = c.conrelid where r.relname = 'signoff_decisions' and c.contype = 'c'")).rows.map((r) => r.def).join(" ");
    assert.match(checks, /owner_on_behalf/);
    assert.match(checks, /guest/);
    const w = await cols("workspaces");
    for (const c of ["agency_managed", "signoff_logged_at"]) assert.ok(w.includes(c), `workspaces.${c}`);
  } finally {
    await db.close();
  }
});
