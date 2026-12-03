// UI-91 (re-tested at BP-01b): back / refresh / double-submit must not repeat a create. The
// action wrapper's idempotency key makes a step apply exactly once; a replay is a no-op and
// does not bump the change counter or write a second audit row.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { runAction } from "../../src/lib/db/action";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("UI-91 wrapper idempotency prevents duplicate creates", () => {
  it("a double-submit with the same idempotency key creates one row and one audit row", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const ctx = { role: "owner" as const, ws, actorId: null };
    const spec = () => ({
      name: "settings.set",
      idempotencyId: "step-1",
      input: { name: "pace", value: 20 },
      subject: "pace",
      run: async (tx: import("../../src/lib/db/client").PgClient) => {
        await tx.query("insert into settings_local(name, value) values ('pace', '20'::jsonb)");
      },
    });

    const before = await db.changeCounter();
    const first = await runAction(db, ctx, spec());
    const second = await runAction(db, ctx, spec());

    expect(first.ok && first.applied).toBe(true);
    expect(second.ok && !(second as { applied: boolean }).applied).toBe(true);

    const rows = await db.query<{ n: number }>("select count(*)::int as n from settings_local where name='pace'");
    expect(rows.rows[0].n).toBe(1);
    expect(await db.changeCounter()).toBe(before + 1);

    const audits = await db.query<{ n: number }>("select count(*)::int as n from audit_log where action='settings.set'");
    expect(audits.rows[0].n).toBe(1);
  });

  it("refuses the action for a non-owner role", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const r = await runAction(
      db,
      { role: "viewer", ws, actorId: null },
      {
        name: "settings.set",
        idempotencyId: "step-2",
        input: {},
        run: async (tx) => {
          await tx.query("insert into settings_local(name, value) values ('x', '1'::jsonb)");
        },
      },
    );
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("forbidden");
  });
});
