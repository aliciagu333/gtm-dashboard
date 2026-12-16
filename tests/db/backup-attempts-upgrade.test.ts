// Database rung (BP-13b, D482, DB-112): v43 adds backups.status and failure_code. A saved v42
// database keeps every backup row; one that verified becomes 'verified', one that never did
// becomes 'failed', and a new row starts 'pending' (an attempt not yet finished).
import { test } from "node:test";
import assert from "node:assert/strict";
import { rawClient } from "../support/db";
import { runMigrations } from "../../src/lib/db/migrate";
import { MIGRATIONS } from "../../src/lib/db/migrations";

const V43 = MIGRATIONS.find((m) => m.name === "0043_backup_attempts");

test("v42 -> latest: existing backups survive with a status from verified_at; new rows start pending", async () => {
  assert.ok(V43, "migration 0043_backup_attempts exists");
  const c = await rawClient();
  try {
    await runMigrations(c, MIGRATIONS.filter((m) => m.version < 43));
    await c.query(
      `insert into backups (backup_id, change_counter, device_id, checksum, verified_at)
       values ('bk_ok', 5, 'd1', 'abc', now()), ('bk_never', 6, 'd1', 'def', null)`,
    );
    const r = await runMigrations(c, MIGRATIONS);
    assert.ok(r.applied.includes(43), `applied ${JSON.stringify(r.applied)}`);
    const rows = await c.query<{ backup_id: string; status: string; failure_code: string | null }>(
      "select backup_id, status, failure_code from backups order by backup_id",
    );
    assert.deepEqual(rows.rows, [
      { backup_id: "bk_never", status: "failed", failure_code: null },
      { backup_id: "bk_ok", status: "verified", failure_code: null },
    ]);
    await c.query("insert into backups (backup_id, change_counter, device_id, checksum) values ('bk_new', 7, 'd1', 'x')");
    const n = await c.query<{ status: string }>("select status from backups where backup_id = 'bk_new'");
    assert.equal(n.rows[0].status, "pending");
    await assert.rejects(c.query("update backups set status = 'done' where backup_id = 'bk_new'"));
  } finally {
    await c.close();
  }
});
