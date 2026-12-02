// DB-102: running the current migrations on an existing (previous-prompt) database boots cleanly.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, snapshot, reopen } from "../support/db";
import { MIGRATIONS, maxVersion } from "../../src/lib/db/migrations";
import type { Db } from "../../src/lib/db/open";

let db: Db | null = null;
let re: Db | null = null;
afterEach(async () => { await db?.close(); await re?.close(); db = null; re = null; });

describe("DB-102 existing database upgrades and boots", () => {
  it("re-opens a seeded database with no pending migrations and passing integrity", async () => {
    db = await openMemoryDb();
    await db.safeWrite("note", async (tx) => {
      await tx.query("insert into settings_local(name, value) values ('note', '\"v1\"'::jsonb)");
    });
    const dump = await snapshot(db);

    re = await reopen(dump); // opens the already-migrated database again
    expect(await re.schemaVersion()).toBe(maxVersion(MIGRATIONS));
    expect(re.readOnly).toBe(false);
    const integrity = await re.integrityCheck();
    expect(integrity.ok).toBe(true);
    const ws = await re.query<{ n: number }>("select count(*)::int as n from workspaces");
    expect(ws.rows[0].n).toBe(1);
    const note = await re.query<{ value: string }>("select value::text as value from settings_local where name = 'note'");
    expect(note.rows[0].value).toBe('"v1"');
  });
});
