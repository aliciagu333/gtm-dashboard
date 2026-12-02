/**
 * DB-64: freshness/expiry is always evaluated against an explicit instant passed by the
 * caller (from clock.nowMs() or a DB clock_timestamp()), never a stale transaction-start
 * time, so a 30-day expiry is deterministic at month ends and under long transactions.
 */
export function isExpired(expiresAtMs: number, atMs: number): boolean {
  return atMs >= expiresAtMs;
}
