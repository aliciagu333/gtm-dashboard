// D209 (UI-92): the edited-migration check (CC-24) hashes migration text in the page with Web Crypto
// instead of one database query per migration. The digest must equal what the database computes
// and what schema_version already stores, or every existing founder database would be refused.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { sqlChecksum, dbChecksum, runMigrations } from "../../src/lib/db/migrate";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("migration checksums (CC-24, D209)", () => {
  it("the page's digest equals the database's for every migration and for non-ASCII text", async () => {
    db = await openMemoryDb();
    for (const m of MIGRATIONS) expect(await sqlChecksum(db.raw, m.sql), `v${m.version}`).toBe(await dbChecksum(db.raw, m.sql));
    for (const s of ["", "-- café §8 → ✓ 日本語 😀", "select 1;\r\n"]) expect(await sqlChecksum(db.raw, s)).toBe(await dbChecksum(db.raw, s));
  });

  it("matches what schema_version stored, and an edited migration is still refused", async () => {
    db = await openMemoryDb();
    const stored = await db.query<{ version: number; checksum: string }>("select version, checksum from schema_version order by version");
    expect(stored.rows.length).toBe(MIGRATIONS.length);
    for (const r of stored.rows) {
      const m = MIGRATIONS.find((x) => x.version === r.version)!;
      expect(await sqlChecksum(db.raw, m.sql), `v${r.version}`).toBe(r.checksum);
    }
    const edited = MIGRATIONS.map((m, i) => (i === 3 ? { ...m, sql: `${m.sql}\n-- edited` } : m));
    await expect(runMigrations(db.raw, edited)).rejects.toThrow(/edited after it was applied/);
  });
});
