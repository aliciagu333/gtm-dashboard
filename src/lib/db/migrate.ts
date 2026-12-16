/**
 * The migration runner (ARCHITECTURE_V2_INTEGRITY §8). Forward-only, run once by the
 * leader, each migration inside one transaction (except those marked outsideTransaction,
 * DB-71). A database newer than the running code opens read-only and asks to reload
 * (DB-109, UI-94). A migration that fails half-way rolls back; the previous schema keeps
 * working (DB-109). An already-applied migration whose text changed is refused (CC-24).
 */
import type { PgClient } from "./client";
import { Migration, maxVersion } from "./migrations";

export interface MigrateResult {
  applied: number[];
  readOnly: boolean;
  reason?: "schema_newer";
  failed?: { version: number; error: string };
  dbVersion: number;
  codeVersion: number;
}

export interface MigrateOptions {
  /** Runs before each pending migration — BP-01b wires this to "back up first". */
  beforeMigrate?: (version: number) => void | Promise<void>;
}

/**
 * SHA-256 (hex) of the migration's UTF-8 text: the value schema_version stores. Hashed in the page
 * with Web Crypto (the same bytes and digest as Postgres' sha256(convert_to($1, 'UTF8'))), so the
 * edited-migration check on every open costs no database round trip per migration (UI-92, D212);
 * the database computes it where Web Crypto is missing.
 */
export async function sqlChecksum(client: PgClient, sql: string): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (subtle) {
    const digest = new Uint8Array(await subtle.digest("SHA-256", new TextEncoder().encode(sql)));
    let hex = "";
    for (const b of digest) hex += b.toString(16).padStart(2, "0");
    return hex;
  }
  return dbChecksum(client, sql);
}

/** The database's own digest of the same text (the reference sqlChecksum must equal). */
export async function dbChecksum(client: PgClient, sql: string): Promise<string> {
  const r = await client.query<{ cs: string }>(
    "select encode(sha256(convert_to($1, 'UTF8')), 'hex') as cs",
    [sql],
  );
  return r.rows[0].cs;
}

export async function runMigrations(
  client: PgClient,
  migrations: Migration[],
  opts: MigrateOptions = {},
): Promise<MigrateResult> {
  // Create the version table only when it is missing: a DDL statement on every open makes the
  // database worker flush to IndexedDB (UI-92, D219), and a quiet open writes nothing.
  const has = await client.query<{ t: string | null }>("select to_regclass('schema_version')::text as t");
  if (!has.rows[0]?.t) {
    await client.exec(
      "create table if not exists schema_version (version integer primary key, name text not null, checksum text not null, applied_at timestamptz not null default now())",
    );
  }
  const sorted = [...migrations].sort((a, b) => a.version - b.version);
  const codeVersion = maxVersion(migrations);
  const appliedRows = await client.query<{ version: number; checksum: string }>(
    "select version, checksum from schema_version order by version",
  );
  const applied = new Map(appliedRows.rows.map((r) => [r.version, r.checksum]));
  const dbVersion = appliedRows.rows.reduce((m, r) => Math.max(m, r.version), 0);

  // A database newer than the code must not be touched: open read-only, ask to reload.
  if (dbVersion > codeVersion) {
    return { applied: [], readOnly: true, reason: "schema_newer", dbVersion, codeVersion };
  }

  // Refuse any already-applied migration whose text was edited in place.
  for (const m of sorted) {
    const recorded = applied.get(m.version);
    if (recorded !== undefined && recorded !== (await sqlChecksum(client, m.sql))) {
      throw new Error(`migration ${m.version} (${m.name}) was edited after it was applied`);
    }
  }

  const appliedNow: number[] = [];
  for (const m of sorted) {
    if (applied.has(m.version)) continue; // run once, forward-only
    await opts.beforeMigrate?.(m.version);
    const cs = await sqlChecksum(client, m.sql);
    try {
      if (m.outsideTransaction) {
        await client.exec(m.sql);
        await client.query(
          "insert into schema_version (version, name, checksum) values ($1, $2, $3)",
          [m.version, m.name, cs],
        );
      } else {
        await client.transaction(async (tx) => {
          await tx.exec(m.sql);
          await tx.query(
            "insert into schema_version (version, name, checksum) values ($1, $2, $3)",
            [m.version, m.name, cs],
          );
        });
      }
    } catch (e) {
      return { applied: appliedNow, readOnly: false, failed: { version: m.version, error: String(e) }, dbVersion, codeVersion };
    }
    appliedNow.push(m.version);
  }

  return { applied: appliedNow, readOnly: false, dbVersion, codeVersion };
}
