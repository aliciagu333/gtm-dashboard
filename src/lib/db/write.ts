/**
 * The one write path (BUG_PREVENTION §2b BR-3). Every state change is one transaction with
 * an idempotency key, so a write is applied exactly once even across a leader handover
 * (DB-108), and the backup change counter rises by exactly one per applied write (DB-110).
 * `safeWrite` turns a storage-quota failure on commit into a plain typed result (DB-105).
 */
import type { PgClient } from "./client";
import { isQuotaExceededError, isLeaderChangedError } from "./client";

export const QUOTA_MESSAGE =
  "Your browser storage is full. Free up space (remove other site data or large downloads), then try again.";

export interface WriteOnceResult<T> {
  applied: boolean;
  result: T | null;
}

export type SafeWriteOutcome<T> =
  | { ok: true; applied: boolean; result: T | null }
  | { ok: false; code: "quota_exceeded"; message: string };

/**
 * Run `fn` in one transaction, guarded by an idempotency id. A replay of the same id is a
 * no-op (applied=false) and does not bump the change counter. The id row and the work commit
 * or roll back together, so a crash mid-write leaves nothing partial.
 */
/**
 * Run an exactly-once write; if the tab holding the database closed mid-write, wait for the new
 * leader and run it once more with the same idempotency id (DB-108). The first attempt either
 * rolled back (nothing applied, the id not recorded) or committed (the id is recorded, so the
 * replay is a no-op), so the change lands exactly once.
 */
async function retryOnLeaderChange<T>(client: PgClient, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (!isLeaderChangedError(e)) throw e;
    await (client as { ready?: () => Promise<void> }).ready?.();
    return run();
  }
}

export async function writeOnce<T>(
  client: PgClient,
  idempotencyId: string,
  fn: (tx: PgClient) => Promise<T>,
): Promise<WriteOnceResult<T>> {
  return retryOnLeaderChange(client, () =>
    client.transaction(async (tx) => {
      const claim = await tx.query<{ id: string }>(
        "insert into idempotency_keys (id) values ($1) on conflict do nothing returning id",
        [idempotencyId],
      );
      if (claim.rows.length === 0) {
        return { applied: false, result: null };
      }
      const result = await fn(tx);
      await tx.query("update app_meta set value = (value::bigint + 1)::text where name = 'change_counter'");
      return { applied: true, result };
    }),
  );
}

export async function safeWrite<T>(
  client: PgClient,
  idempotencyId: string,
  fn: (tx: PgClient) => Promise<T>,
): Promise<SafeWriteOutcome<T>> {
  try {
    const r = await writeOnce(client, idempotencyId, fn);
    return { ok: true, applied: r.applied, result: r.result };
  } catch (e) {
    if (isQuotaExceededError(e)) {
      return { ok: false, code: "quota_exceeded", message: QUOTA_MESSAGE };
    }
    throw e;
  }
}

/**
 * Like `writeOnce`, but does NOT bump the founder change counter. Used only for internal
 * bookkeeping that is not a founder data change — recording a verified backup, updating the
 * device registry — so the "is my current data backed up?" chip (DB-110) compares founder
 * changes to the last verified backup, not backup/device writes themselves. Still exactly-once.
 */
export async function writeInfra<T>(
  client: PgClient,
  idempotencyId: string,
  fn: (tx: PgClient) => Promise<T>,
): Promise<WriteOnceResult<T>> {
  return retryOnLeaderChange(client, () =>
    client.transaction(async (tx) => {
      const claim = await tx.query<{ id: string }>(
        "insert into idempotency_keys (id) values ($1) on conflict do nothing returning id",
        [idempotencyId],
      );
      if (claim.rows.length === 0) {
        return { applied: false, result: null };
      }
      const result = await fn(tx);
      return { applied: true, result };
    }),
  );
}
