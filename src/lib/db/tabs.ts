/**
 * Multi-tab leader (ARCHITECTURE_V2_INTEGRITY §2). One leader tab owns the database;
 * writes go only through it, serialised by a lock (navigator.locks in the browser, an
 * in-process mutex in tests and the single-tab fallback — DB-107). If the leader closes
 * mid-write, the follower becomes leader and retries once with the same idempotency id, so
 * the write is applied exactly once (DB-108).
 */
import type { PgClient } from "./client";
import { ReadOnlyError } from "./client";
import type { Db } from "./open";
import { writeOnce, WriteOnceResult } from "./write";

/** Budget for another tab to take over leadership after the leader closes. */
export const LEADER_ELECTION_TIMEOUT_MS = 2000;

/** Thrown when the leader tab goes away during a write; the caller retries with the same id. */
export class LeaderChangedError extends Error {
  constructor(message = "leader changed") {
    super(message);
    this.name = "LeaderChangedError";
  }
}

/** A mutual-exclusion lock. In the browser this is backed by navigator.locks.request. */
export interface TabLock {
  request<T>(name: string, fn: () => Promise<T>): Promise<T>;
}

/** In-process serialising lock used in tests and when only one tab is open. */
export class MutexLock implements TabLock {
  private tail: Promise<unknown> = Promise.resolve();
  request<T>(_name: string, fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn, fn);
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

/** A tab's handle on the workspace. Writes route through the leader lock. */
export class Tab {
  private readonly db: Db;
  private readonly lock: TabLock;
  readonly name: string;

  constructor(opts: { db: Db; lock: TabLock; name: string }) {
    this.db = opts.db;
    this.lock = opts.lock;
    this.name = opts.name;
  }

  write<T>(idempotencyId: string, fn: (tx: PgClient) => Promise<T>): Promise<WriteOnceResult<T>> {
    if (this.db.readOnly) throw new ReadOnlyError();
    return this.lock.request("gtm-leader", async () => {
      try {
        return await writeOnce(this.db.raw, idempotencyId, fn);
      } catch (e) {
        // The leader closed mid-write: the transaction rolled back (nothing applied, the id
        // not recorded), so a new leader can retry once with the same id — exactly once.
        if (e instanceof LeaderChangedError) {
          return await writeOnce(this.db.raw, idempotencyId, fn);
        }
        throw e;
      }
    });
  }

  query<T = Record<string, unknown>>(sql: string, params?: unknown[]) {
    return this.db.query<T>(sql, params);
  }
}
