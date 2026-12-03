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

export function backupSendBlocked(r: SendReadiness, nowMs: number): SendBlock {
  if (r.lastVerifiedAtMs === null) return { blocked: true, reason: "no_verified_backup" };
  if (r.pendingUpload) return { blocked: true, reason: "backup_pending" };
  if (nowMs - r.lastVerifiedAtMs >= BACKUP_STALE_BLOCK_MS) return { blocked: true, reason: "backup_stale" };
  return { blocked: false };
}
