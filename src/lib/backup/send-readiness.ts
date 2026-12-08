/**
 * Backup-based sending gate (DB-112, DB-113; flag exposed here, enforced in BP-12a). Sending
 * is blocked while a backup upload is pending (interrupted close must verify before any send)
 * and after 24 h without a verified backup (protects opt-out records when Drive is down).
 */
export const BACKUP_STALE_BLOCK_MS = 24 * 60 * 60 * 1000;

export interface SendReadiness {
  lastVerifiedAtMs: number | null;
  pendingUpload: boolean;
}

export type SendBlockReason = "no_verified_backup" | "backup_pending" | "backup_stale";
export interface SendBlock {
  blocked: boolean;
  reason?: SendBlockReason;
}

/** The backups table as the gate reads it: the newest verified backup, and whether an attempt is
 * still pending (a row is written as pending before upload, v43; an interrupted one is found on
 * open and re-run, DB-112). Any shape the database does not hold reads as "no verified backup". */
export async function readSendReadiness(db: { query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> }): Promise<SendReadiness> {
  const r = await db.query<{ ms: number | null; pending: number }>(
    `select (extract(epoch from max(verified_at) filter (where status = 'verified')) * 1000)::float8 as ms,
            count(*) filter (where status = 'pending')::int as pending
       from backups`,
  );
  const ms = r.rows[0]?.ms;
  return { lastVerifiedAtMs: ms === null || ms === undefined ? null : Number(ms), pendingUpload: Number(r.rows[0]?.pending ?? 0) > 0 };
}

export function backupSendBlocked(r: SendReadiness, nowMs: number): SendBlock {
  if (r.lastVerifiedAtMs === null) return { blocked: true, reason: "no_verified_backup" };
  if (r.pendingUpload) return { blocked: true, reason: "backup_pending" };
  if (nowMs - r.lastVerifiedAtMs >= BACKUP_STALE_BLOCK_MS) return { blocked: true, reason: "backup_stale" };
  return { blocked: false };
}
