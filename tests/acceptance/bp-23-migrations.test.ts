// BP-23 tests-first (tests-ahead draft): the dsr_requests, notif_prefs and erasure_log tables
// (DATA_MODEL §3e, §8, D560) with constraints, and an upgrade fixture from the schema before
// BP-23 (BP-01a). Column names follow DATA_MODEL; a builder records any rename in a D#.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, rawClient, type Db } from "../support/db";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { runMigrations } from "../../src/lib/db/migrate";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const colsOf = async (d: Db, t: string) =>
  (await d.query<{ c: string }>("select column_name as c from information_schema.columns where table_name = $1", [t])).rows.map((r) => r.c);

describe("BP-23 migrations", () => {
  it("dsr_requests: person ref, type (export/delete), logged_by, due_at, done_at; type is constrained", async () => {
    // @spec: docs/spec/DATA_MODEL.md "dsr_requests | person ref, type (export/delete), logged_by, due_at (+30 days), done_at"
    db = await openMemoryDb();
    for (const c of ["workspace_id", "person_ref", "type", "logged_by", "due_at", "done_at", "status"]) expect(await colsOf(db, "dsr_requests")).toContain(c);
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const ins = (type: string) =>
      db!.raw.query("insert into dsr_requests (workspace_id, person_ref, type, logged_by, due_at) values ($1, 'h:abc', $2, 'owner', now() + interval '30 days')", [ws, type]);
    await ins("delete");
    await ins("export");
    await expect(ins("rectify")).rejects.toThrow();
  });

  it("notif_prefs: digest_time, tz, also_email_me; one row per membership", async () => {
    // @spec: docs/spec/DATA_MODEL.md "notif_prefs | BP-23 (D560): membership, digest_time, tz (IANA, from the browser), also_email_me; one row per membership in v1"
    db = await openMemoryDb();
    for (const c of ["membership_id", "digest_time", "tz", "also_email_me"]) expect(await colsOf(db, "notif_prefs")).toContain(c);
    const m = (await db.query<{ id: string }>("select id from memberships limit 1")).rows[0].id;
    const ins = () => db!.raw.query("insert into notif_prefs (membership_id, digest_time, tz, also_email_me) values ($1, '08:30', 'Europe/Berlin', false)", [m]);
    await ins();
    await expect(ins()).rejects.toThrow();
  });

  it("erasure_log: hashed identifier, requested_at, completed_at; append-only", async () => {
    // @spec: docs/spec/DATA_MODEL.md "erasure_log | BP-23 (D560): hashed identifier, requested_at, completed_at; append-only"
    db = await openMemoryDb();
    for (const c of ["identifier_hash", "requested_at", "completed_at"]) expect(await colsOf(db, "erasure_log")).toContain(c);
    await db.raw.query("insert into erasure_log (identifier_hash, requested_at, completed_at) values ('h:1', now(), now())");
    await expect(db.raw.query("update erasure_log set identifier_hash = 'h:2'")).rejects.toThrow();
    await expect(db.raw.query("delete from erasure_log")).rejects.toThrow();
    await expect(db.raw.query("insert into erasure_log (identifier_hash, requested_at) values ('someone@example.com', now())")).rejects.toThrow();
  });

  it("a database from before BP-23 upgrades cleanly", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "with constraints and an upgrade fixture (BP-01a)"
    const first = MIGRATIONS.find((m) => m.sql.search(/create table (if not exists )?(dsr_requests|notif_prefs|erasure_log)\b/i) >= 0);
    expect(first, "BP-23's migration creates its tables").toBeDefined();
    const client = await rawClient();
    await runMigrations(client, MIGRATIONS.filter((m) => m.version < first!.version));
    await client.query("insert into workspaces (name) values ('Old')");
    const r = await runMigrations(client, MIGRATIONS);
    expect(r.failed).toBeUndefined();
    expect(r.readOnly).toBe(false);
    for (const t of ["dsr_requests", "notif_prefs", "erasure_log"]) {
      expect((await client.query<{ n: number }>(`select count(*)::int as n from ${t}`)).rows[0].n, t).toBe(0);
    }
  });
});
