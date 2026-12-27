/**
 * The typed query client all database code uses (ARCHITECTURE_V2_INTEGRITY §2).
 * No app code touches PGlite directly: it goes through PgClient, so the leader tab,
 * tests and a future worker transport all look the same. Every write is one
 * transaction; a crash leaves the whole change or none of it.
 */
import { PGlite, type PGliteInterface } from "@electric-sql/pglite";
import { isLeaderChangedError } from "./client-errors";
export { isLeaderChangedError, isQuotaExceededError, QuotaExceededError } from "./client-errors";

export interface QueryResult<T> {
  rows: T[];
}

/** The one database interface. A transaction callback also receives a PgClient. */
export interface PgClient {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
  transaction<T>(fn: (tx: PgClient) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Thrown when a write is attempted while the database is read-only (schema newer than code). */
export class ReadOnlyError extends Error {
  constructor(message = "database is read-only: its schema is newer than this version — reload to continue") {
    super(message);
    this.name = "ReadOnlyError";
  }
}

/** A statement that only reads, so repeating it after a leader handover is always safe. */
const READ_ONLY_SQL = /^\s*(select|with|show|explain|values)\b/i;

interface RawQueryable {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
}

/** A PgClient backed by a PGlite transaction (no nested transactions, no close). */
class PgliteTxClient implements PgClient {
  constructor(private readonly tx: RawQueryable) {}
  async query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>> {
    const r = await this.tx.query<T>(sql, params);
    return { rows: r.rows };
  }
  async exec(sql: string): Promise<void> {
    await this.tx.exec(sql);
  }
  transaction<T>(): Promise<T> {
    return Promise.reject(new Error("nested transactions are not supported"));
  }
  async close(): Promise<void> {
    /* a transaction does not own the connection */
  }
}

/** A PgClient backed by a PGlite database instance (the leader tab's connection). */
export class PgliteClient implements PgClient {
  constructor(private readonly pg: PGliteInterface) {}

  async query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>> {
    try {
      const r = await this.pg.query<T>(sql, params as unknown[] | undefined);
      return { rows: r.rows };
    } catch (e) {
      // The leader tab closed mid-read: wait for the new leader and read again (DB-108). Writes
      // are never repeated here; they go through writeOnce, which retries with its idempotency id.
      if (!isLeaderChangedError(e) || !READ_ONLY_SQL.test(sql)) throw e;
      await this.pg.waitReady;
      const r = await this.pg.query<T>(sql, params as unknown[] | undefined);
      return { rows: r.rows };
    }
  }

  /** Wait until this tab is connected to the (possibly new) leader's database. */
  async ready(): Promise<void> {
    await this.pg.waitReady;
  }

  async exec(sql: string): Promise<void> {
    await this.pg.exec(sql);
  }

  async transaction<T>(fn: (tx: PgClient) => Promise<T>): Promise<T> {
    const out = (await this.pg.transaction(async (tx) => fn(new PgliteTxClient(tx as unknown as RawQueryable)))) as T;
    // PGlite flushes to IndexedDB after a plain query but not after a transaction's COMMIT, so a
    // committed write could be lost if the tab navigates or closes before the next query. Flush
    // now, so "saved" always means saved to disk (D352). A no-op for an in-memory database.
    await this.pg.syncToFs();
    return out;
  }

  async close(): Promise<void> {
    await this.pg.close();
  }

  /**
   * Dump the whole database to bytes (a backup, a download, a safety copy). Compressed (D273): an
   * empty database is 46 MB plain and 6 MB compressed, and one goes to Drive after every change.
   */
  async dump(): Promise<Blob | File> {
    try {
      return await this.pg.dumpDataDir("gzip");
    } catch (e) {
      if (!isLeaderChangedError(e)) throw e; // the tab that held the database closed: ask the next one
      await this.pg.waitReady;
      return this.pg.dumpDataDir("gzip");
    }
  }

  /** Reopen a database from a dump (a reload, or a new device restoring a backup). */
  static async loadFromDump(dump: Blob | File): Promise<PgliteClient> {
    return new PgliteClient(await PGlite.create({ loadDataDir: dump }));
  }
}
