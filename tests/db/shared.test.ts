// BP-32 database rung: memberships columns for invites and kits, owner_delegations that can never hold
// send approval, owner_away, owner_requests, and accounts.owner_user_id (DATA_MODEL §3a, D650).
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { wsOf } from "../support/later";

test("memberships invite and kit columns; owner_delegations refuses send approval; owner_away and owner_requests exist", async () => {
  const db = await openMemoryDb();
  try {
    const cols = async (t: string) => (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = $1", [t])).rows.map((r) => r.column_name);
    const m = await cols("memberships");
    for (const c of ["invite_email", "invite_token_hash", "invite_expires_at", "invite_sent_count", "invite_last_sent_at", "can_read_kits", "last_used_at"]) assert.ok(m.includes(c), `memberships.${c}`);
    for (const c of ["grantee", "action"]) assert.ok((await cols("owner_delegations")).includes(c), `owner_delegations.${c}`);
    assert.ok((await cols("owner_away")).length > 0, "owner_away exists");
    for (const c of ["prepared_by", "status", "owner_note", "last_nudged_at"]) assert.ok((await cols("owner_requests")).includes(c), `owner_requests.${c}`);
    assert.ok((await cols("accounts")).includes("owner_user_id"), "accounts.owner_user_id");
    const ws = await wsOf(db);
    const admin = (await db.query<{ id: string }>("insert into memberships (workspace_id, user_id, role, status) values ($1, gen_random_uuid(), 'admin', 'active') returning id", [ws])).rows[0].id;
    await db.query("insert into owner_delegations (workspace_id, grantee, action) values ($1, $2, 'keep_undo')", [ws, admin]);
    for (const bad of ["approve_sends", "send", "sequence.approve"]) {
      await assert.rejects(db.query("insert into owner_delegations (workspace_id, grantee, action) values ($1, $2, $3)", [ws, admin, bad]), `delegation ${bad} refused`);
    }
  } finally {
    await db.close();
  }
});
