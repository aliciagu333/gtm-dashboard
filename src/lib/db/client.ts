/**
 * The typed query client all database code uses (ARCHITECTURE_V2_INTEGRITY §2).
 * No app code touches PGlite directly: it goes through PgClient, so the leader tab,
 * tests and a future worker transport all look the same. Every write is one
 * transaction; a crash leaves the whole change or none of it.
 */
import { IdbFs, Mutex, PGlite } from "@electric-sql/pglite";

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

/** Thrown when the browser refuses to persist a write because storage is full (DB-105). */
export class QuotaExceededError extends Error {
  constructor(message = "Storage quota exceeded") {
    super(message);
    this.name = "QuotaExceededError";
  }
}

/** Thrown when a write is attempted while the database is read-only (schema newer than code). */
export class ReadOnlyError extends Error {
  constructor(message = "database is read-only: its schema is newer than this version — reload to continue") {
    super(message);
    this.name = "ReadOnlyError";
  }
}

/** True for a QuotaExceededError or a native DOMException of the same name. */
export function isQuotaExceededError(e: unknown): boolean {
  if (e instanceof QuotaExceededError) return true;
  return (
    typeof e === "object" &&
    e !== null &&
    "name" in e &&
    (e as { name?: unknown }).name === "QuotaExceededError"
  );
}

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

/** The part of a BroadcastChannel the cross-tab watch uses (a fake in unit tests). */
export interface TabChannel {
  postMessage(message: unknown): void;
  onmessage: ((event: unknown) => void) | null;
}

/** A plain read: it changes nothing, so other tabs need not be told. */
const READ_ONLY_SQL = /^\s*(select|show|explain)\b/i;

/**
 * The IndexedDB filesystem, minus the flush after a read (UI-92, D210). PGlite copies its whole
 * file tree to IndexedDB after every statement outside a transaction, reads included: a full
 * tree compare that costs about 200 ms a query in Safari's engine and 25 ms in Chrome's. A read
 * changes no data, so PgliteClient holds the flush while a read-only statement (READ_ONLY_SQL,
 * the same test the cross-tab notice relies on, D498) runs. Writes flush exactly as before, and
 * any file a read touched goes to disk with the next write's flush.
 */
export class ReadSkippingIdbFs extends IdbFs {
  /** More than 0 while PgliteClient runs a statement that needs no flush. */
  held = 0;
  override async syncToFs(relaxedDurability?: boolean): Promise<void> {
    if (this.held > 0) return;
    return super.syncToFs(relaxedDurability);
  }
}

/** A PgClient backed by a PGlite database instance (the leader tab's connection). */
export class PgliteClient implements PgClient {
  // One statement or transaction at a time (PGlite runs them one at a time anyway), so a held
  // flush can never swallow another statement's write.
  private readonly lock = new Mutex();
  private stale = false;
  private reopening: Promise<void> | null = null;
  private reopen: (() => Promise<PGlite>) | null = null;
  private notify: (() => void) | null = null;

  constructor(private pg: PGlite) {}

  /**
   * Every tab holds its own PGlite, and every query flushes that tab's whole copy to IndexedDB,
   * so a tab opened before another tab's write would put the old data back on its next query
   * (an opt-out undone, D498). After each committed write this tab tells the others; a tab told
   * so reopens the database from IndexedDB before its next query and never flushes its old copy.
   */
  watchOtherTabs(channel: TabChannel, reopen: () => Promise<PGlite>): void {
    this.reopen = reopen;
    channel.onmessage = () => {
      this.stale = true;
    };
    this.notify = () => channel.postMessage({ type: "db-changed" });
  }

  private async fresh(): Promise<void> {
    if (this.reopening) await this.reopening;
    if (!this.stale || !this.reopen) return;
    this.stale = false;
    // The old instance is dropped, not closed: closing would flush its old copy.
    this.reopening = this.reopen()
      .then((pg) => {
        this.pg = pg;
      })
      .catch((e: unknown) => {
        this.stale = true;
        throw e;
      })
      .finally(() => {
        this.reopening = null;
      });
    await this.reopening;
  }

  /** The filesystem whose flush can be held, when this database lives in IndexedDB. */
  private holdable(): ReadSkippingIdbFs | null {
    const fs = (this.pg as unknown as { fs?: unknown }).fs;
    return fs instanceof ReadSkippingIdbFs ? fs : null;
  }

  /** Run fn with the per-statement flush held (released before any flush of our own). */
  private async held<T>(fn: () => Promise<T>): Promise<T> {
    const fs = this.holdable();
    if (fs) fs.held++;
    try {
      return await fn();
    } finally {
      if (fs) fs.held--;
    }
  }

  async query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>> {
    return this.lock.runExclusive(async () => {
      await this.fresh();
      const readOnly = READ_ONLY_SQL.test(sql);
      const run = () => this.pg.query<T>(sql, params as unknown[] | undefined);
      const r = readOnly ? await this.held(run) : await run();
      if (!readOnly) this.notify?.();
      return { rows: r.rows };
    });
  }

  async exec(sql: string): Promise<void> {
    return this.lock.runExclusive(async () => {
      await this.fresh();
      await this.pg.exec(sql);
      this.notify?.();
    });
  }

  async transaction<T>(fn: (tx: PgClient) => Promise<T>): Promise<T> {
    return this.lock.runExclusive(async () => {
      await this.fresh();
      let wrote = false;
      // The flush PGlite does after BEGIN is held: the one below covers the whole transaction.
      const out = (await this.held(() =>
        this.pg.transaction(async (tx) => {
          const result = await fn(new PgliteTxClient(tx as unknown as RawQueryable));
          if (this.notify) {
            const r = await (tx as unknown as RawQueryable).query<{ x: string | null }>("select txid_current_if_assigned()::text as x");
            wrote = r.rows[0]?.x != null;
          }
          return result;
        }),
      )) as T;
      // PGlite flushes to IndexedDB after a plain query but not after a transaction's COMMIT, so a
      // committed write could be lost if the tab navigates or closes before the next query. Flush
      // now, so "saved" always means saved to disk (D352). A no-op for an in-memory database.
      await this.pg.syncToFs();
      if (wrote) this.notify?.();
      return out;
    });
  }

  async close(): Promise<void> {
    await this.pg.close();
  }

  /** Dump the whole database to bytes (a backup export / tab-close snapshot). */
  async dump(): Promise<Blob | File> {
    return this.lock.runExclusive(async () => {
      await this.fresh();
      return this.pg.dumpDataDir("none");
    });
  }

  /** Reopen a database from a dump (a reload, or a new device restoring a backup). */
  static async loadFromDump(dump: Blob | File): Promise<PgliteClient> {
    return new PgliteClient(await PGlite.create({ loadDataDir: dump }));
  }
}
