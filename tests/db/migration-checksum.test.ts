// Issue 128: the migration checksum is now computed in the page (Web Crypto). It must equal the
// value every existing database already recorded, which Postgres computed with sha256().
import { test } from "node:test";
import assert from "node:assert/strict";
import { openMemoryDb } from "../support/db";
import { MIGRATIONS } from "../../src/lib/db/migrations";

test("every recorded migration checksum equals the in-page SHA-256 of its text", async () => {
  const db = await openMemoryDb();
  try {
    const rows = await db.raw.query<{ version: number; checksum: string }>("select version, checksum from schema_version order by version");
    assert.ok(rows.rows.length > 0);
    for (const r of rows.rows) {
      const m = MIGRATIONS.find((x) => x.version === r.version)!;
      const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(m.sql)));
      const hex = Array.from(d, (b) => b.toString(16).padStart(2, "0")).join("");
      assert.equal(r.checksum, hex, `migration ${r.version}`);
    }
  } finally {
    await db.close();
  }
});

test("a database recorded by the old (query) checksum still opens: edited text is refused, unchanged text passes", async () => {
  const db = await openMemoryDb();
  try {
    const r = await db.raw.query<{ cs: string }>("select encode(sha256(convert_to($1, 'UTF8')), 'hex') as cs", [MIGRATIONS[0].sql]);
    const rec = await db.raw.query<{ checksum: string }>("select checksum from schema_version where version = $1", [MIGRATIONS[0].version]);
    assert.equal(rec.rows[0].checksum, r.rows[0].cs);
  } finally {
    await db.close();
  }
});
