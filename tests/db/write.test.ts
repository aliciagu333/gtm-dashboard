// Database rung: the one write path is idempotent and bumps the change counter once.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { writeOnce, safeWrite } from "../../src/lib/db/write";

test("writeOnce applies once and skips a replay of the same id", async () => {
  const db = await openMemoryDb();
  try {
    const ins = async (tx: import("../../src/lib/db/client").PgClient) => {
      await tx.query("insert into diagnostics(code, context) values ('w', '{}'::jsonb)");
    };
    assert.equal((await writeOnce(db.raw, "id1", ins)).applied, true);
    assert.equal((await writeOnce(db.raw, "id1", ins)).applied, false);
    const n = await db.query<{ n: number }>("select count(*)::int as n from diagnostics where code='w'");
    assert.equal(n.rows[0].n, 1);
  } finally {
    await db.close();
  }
});

test("each applied write raises change_counter by exactly one", async () => {
  const db = await openMemoryDb();
  try {
    const before = await db.changeCounter();
    await safeWrite(db.raw, "a", async (tx) => { await tx.query("insert into settings_local(name,value) values ('a','1'::jsonb)"); });
    await safeWrite(db.raw, "b", async (tx) => { await tx.query("insert into settings_local(name,value) values ('b','1'::jsonb)"); });
    assert.equal(await db.changeCounter(), before + 2);
    // A replayed id does not bump the counter again.
    await safeWrite(db.raw, "a", async (tx) => { await tx.query("insert into settings_local(name,value) values ('a2','1'::jsonb)"); });
    assert.equal(await db.changeCounter(), before + 2);
  } finally {
    await db.close();
  }
});
