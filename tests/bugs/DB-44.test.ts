// DB-44: exactly one audit row per change; no recursive-trigger blow-up.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import type { Db } from "../../src/lib/db/open";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

async function localCount(d: Db): Promise<number> {
  const r = await d.query<{ n: number }>("select count(*)::int as n from audit_log where ws = 'local'");
  return r.rows[0].n;
}

describe("DB-44 exactly one audit row per change", () => {
  it("writes exactly one audit row per update and none for a plain insert, with no recursion", async () => {
    db = await openMemoryDb();
    const before = await localCount(db);
    await db.raw.exec("insert into settings_local(name, value) values ('k', '1'::jsonb)");
    const afterInsert = await localCount(db);
    // D134 (approved by Alicia, M107): DB-44's proof test covers updates; the generic trigger
    // audits UPDATE/DELETE, the same rule DB-107 and the BP-01a concurrency test rely on.
    expect(afterInsert - before).toBe(0);
    await db.raw.query("update settings_local set value = '2'::jsonb where name = 'k'");
    const afterUpdate = await localCount(db);
    expect(afterUpdate - afterInsert).toBe(1);
  });
});
