/**
 * GC-G4 / DB-60 schema guard. No column may be named or typed to hold a Google token,
 * password or AI key (those live in memory or a separate store, never in the database or a
 * backup), and every instant must be `timestamptz` so DST never shifts a send time (DB-60).
 * Pure functions take the column list so they can be unit-tested; `schemaSecurityCheck`
 * reads the live schema from information_schema.
 */
import type { PgClient } from "./client";

export interface ColumnInfo {
  table: string;
  column: string;
  dataType: string;
}

// Column names that would mean a secret is stored. Deliberately NOT a bare "key"
// (app_meta/settings use benign name columns); hashes and checksums are fine.
const SECRET_NAME =
  /(access_token|refresh_token|id_token|token|password|passwd|secret|api[_-]?key|private[_-]?key|credential|vault)/i;

export function findSecretLikeColumns(cols: ColumnInfo[]): ColumnInfo[] {
  return cols.filter((c) => SECRET_NAME.test(c.column));
}

export function findTimestampWithoutTz(cols: ColumnInfo[]): ColumnInfo[] {
  return cols.filter((c) => c.dataType === "timestamp without time zone");
}

export async function listColumns(client: PgClient): Promise<ColumnInfo[]> {
  const r = await client.query<{ table_name: string; column_name: string; data_type: string }>(
    "select table_name, column_name, data_type from information_schema.columns where table_schema = 'public' order by table_name, ordinal_position",
  );
  return r.rows.map((x) => ({ table: x.table_name, column: x.column_name, dataType: x.data_type }));
}

export interface SchemaCheckResult {
  secretLike: ColumnInfo[];
  withoutTz: ColumnInfo[];
  ok: boolean;
}

export async function schemaSecurityCheck(client: PgClient): Promise<SchemaCheckResult> {
  const cols = await listColumns(client);
  const secretLike = findSecretLikeColumns(cols);
  const withoutTz = findTimestampWithoutTz(cols);
  return { secretLike, withoutTz, ok: secretLike.length === 0 && withoutTz.length === 0 };
}
