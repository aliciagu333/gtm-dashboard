// DB-107: two tabs editing one record never lose an edit; writes go only through the leader.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb } from "../support/db";
import { Tab, MutexLock } from "../../src/lib/db/tabs";
import type { Db } from "../../src/lib/db/open";

let db: Db | null = null;
afterEach(async () => { await db?.close(); db = null; });

describe("DB-107 two tabs, one leader", () => {
  it("keeps all alternating edits in order and passes the integrity check", async () => {
    db = await openMemoryDb();
    const lock = new MutexLock();
    const a = new Tab({ db, lock, name: "a" });
    const b = new Tab({ db, lock, name: "b" });
    await db.raw.exec("insert into settings_local(name, value) values ('c', '0'::jsonb)");
    for (let i = 1; i <= 20; i++) {
      const tab = i % 2 === 1 ? a : b;
      await tab.write(`e${i}`, async (tx) => {
        await tx.query("update settings_local set value = $1::jsonb where name = 'c'", [String(i)]);
      });
    }
    const v = await db.query<{ v: number }>("select value::int as v from settings_local where name = 'c'");
    expect(v.rows[0].v).toBe(20);
    const chain = await db.query<{ n: number; mx: number }>(
      "select count(*)::int as n, coalesce(max(seq),0)::int as mx from audit_log where ws = 'local'",
    );
    expect(chain.rows[0].n).toBe(20);
    expect(chain.rows[0].mx).toBe(20);
    expect((await db.integrityCheck()).ok).toBe(true);
  });
});
