/**
 * Open the founder's browser database: run migrations (or go read-only if the schema is
 * newer than the code), seed the single v1 workspace and its Owner, and expose the typed
 * write path and an integrity check (hash-chain verify + row counts + foreign keys).
 */
import type { PgClient } from "./client";
import { ReadOnlyError } from "./client";
import { MIGRATIONS } from "./migrations";
import { runMigrations, MigrateResult, MigrateOptions } from "./migrate";
import { safeWrite, writeOnce, writeInfra, SafeWriteOutcome, WriteOnceResult } from "./write";
import { verifyAuditChain } from "./audit";

export interface IntegrityResult {
  ok: boolean;
  auditValid: boolean;
  auditContiguous: boolean;
  rowCounts: Record<string, number>;
  fkOk: boolean;
}

const COUNTED_TABLES = ["workspaces", "memberships", "settings_local", "audit_log", "diagnostics"];

export class Db {
  constructor(
    readonly raw: PgClient,
    readonly migrateResult: MigrateResult,
  ) {}

  get readOnly(): boolean {
    return this.migrateResult.readOnly;
  }

  query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
    return this.raw.query<T>(sql, params);
  }

  writeOnce<T>(id: string, fn: (tx: PgClient) => Promise<T>): Promise<WriteOnceResult<T>> {
    if (this.readOnly) throw new ReadOnlyError();
    return writeOnce(this.raw, id, fn);
  }

  safeWrite<T>(id: string, fn: (tx: PgClient) => Promise<T>): Promise<SafeWriteOutcome<T>> {
    if (this.readOnly) throw new ReadOnlyError();
    return safeWrite(this.raw, id, fn);
  }

  /** Infra write (backup/device bookkeeping): exactly-once, but not a founder change. */
  writeInfra<T>(id: string, fn: (tx: PgClient) => Promise<T>): Promise<WriteOnceResult<T>> {
    if (this.readOnly) throw new ReadOnlyError();
    return writeInfra(this.raw, id, fn);
  }

  async changeCounter(): Promise<number> {
    const r = await this.raw.query<{ v: string }>("select value as v from app_meta where name = 'change_counter'");
    return Number(r.rows[0].v);
  }

  async schemaVersion(): Promise<number> {
    const r = await this.raw.query<{ v: number | null }>("select max(version)::int as v from schema_version");
    return r.rows[0].v === null ? 0 : Number(r.rows[0].v);
  }

  async integrityCheck(): Promise<IntegrityResult> {
    const heads = await this.raw.query<{ ws: string }>("select ws from audit_heads");
    let auditValid = true;
    let auditContiguous = true;
    for (const { ws } of heads.rows) {
      const c = await verifyAuditChain(this.raw, ws);
      if (!c.valid) auditValid = false;
      if (!c.contiguous) auditContiguous = false;
    }
    const rowCounts: Record<string, number> = {};
    for (const t of COUNTED_TABLES) {
      const r = await this.raw.query<{ n: number }>(`select count(*)::int as n from ${t}`);
      rowCounts[t] = Number(r.rows[0].n);
    }
    const orphan = await this.raw.query<{ n: number }>(
      "select count(*)::int as n from memberships m left join workspaces w on w.id = m.workspace_id where w.id is null",
    );
    const fkOk = Number(orphan.rows[0].n) === 0;
    return { ok: auditValid && auditContiguous && fkOk, auditValid, auditContiguous, rowCounts, fkOk };
  }

  async close(): Promise<void> {
    await this.raw.close();
  }
}

export async function openDatabase(client: PgClient, opts: MigrateOptions = {}): Promise<Db> {
  const migrateResult = await runMigrations(client, MIGRATIONS, opts);
  const db = new Db(client, migrateResult);
  if (!migrateResult.readOnly) {
    const ws = await client.query<{ n: number }>("select count(*)::int as n from workspaces");
    if (Number(ws.rows[0].n) === 0) {
      await client.transaction(async (tx) => {
        // Two tabs can open a new browser at the same time: only the first makes the workspace (D273).
        const w = await tx.query<{ id: string }>("insert into workspaces (name) select 'My workspace' where not exists (select 1 from workspaces) returning id");
        if (!w.rows[0]) return;
        await tx.query(
          "insert into memberships (workspace_id, user_id, role, status) values ($1, null, 'owner', 'active')",
          [w.rows[0].id],
        );
      });
    }
  }
  return db;
}
