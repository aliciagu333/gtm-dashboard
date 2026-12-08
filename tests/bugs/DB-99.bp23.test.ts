// DB-99 re-test at BP-23: the new tables do not cascade. A SQL delete of a workspace that has a
// request, prefs or notifications still errors (on delete restrict), and the suppression and
// erasure records are not tied to a workspace, so nothing can wipe them by cascade.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("DB-99 (BP-23) no cascade from workspaces", () => {
  it("delete from workspaces errors with BP-23 rows present; suppression and erasure records have no workspace FK", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-99 "Given a workspace with data, When `delete from workspaces`, Then error."
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const m = (await db.query<{ id: string }>("select id from memberships limit 1")).rows[0].id;
    await db.raw.query("insert into dsr_requests (workspace_id, person_ref, type, logged_by, due_at) values ($1, 'h:1', 'delete', 'owner', now())", [ws]);
    await db.raw.query("insert into notif_prefs (membership_id, digest_time, tz, also_email_me) values ($1, '08:00', 'UTC', false)", [m]);
    await expect(db.raw.query("delete from workspaces")).rejects.toThrow();
    const fks = await db.query<{ t: string; rule: string }>(
      `select tc.table_name as t, rc.delete_rule as rule from information_schema.table_constraints tc
         join information_schema.referential_constraints rc on rc.constraint_name = tc.constraint_name
        where tc.constraint_type = 'FOREIGN KEY' and tc.table_name in ('dsr_requests', 'notif_prefs', 'erasure_log', 'suppression_global')`,
    );
    expect(fks.rows.filter((r) => r.rule === "CASCADE")).toEqual([]);
    expect(fks.rows.filter((r) => r.t === "erasure_log" || r.t === "suppression_global")).toEqual([]);
  });
});
