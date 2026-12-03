/**
 * Restore decision (DB-110, mutation-tested safety core). A backup is auto-restored only when
 * local is empty, or local is a proven ancestor of the newest verified backup. Diverged
 * histories (local has changes the backup doesn't) are never auto-merged: the founder is
 * shown a comparison and chooses. Pure logic; the manager supplies local state and the list.
 */
export interface LocalState {
  empty: boolean;
  changeCounter: number;
  deviceId: string;
  lastBackupId: string | null;
}

export interface BackupRef {
  backupId: string;
  changeCounter: number;
  deviceId: string;
  parentBackupId: string | null;
  verified: boolean;
  createdAtMs: number;
  driveFileId?: string;
}

export type RestoreDecision =
  | { action: "restore"; reason: "local_empty" | "local_is_ancestor" }
  | { action: "keep_local"; reason: "no_verified_backup" | "up_to_date" }
  | { action: "ask"; reason: "diverged" };

/** The newest verified backup (by change counter, then creation time), or null. */
export function newestVerified(backups: BackupRef[]): BackupRef | null {
  let best: BackupRef | null = null;
  for (const b of backups) {
    if (!b.verified) continue;
    if (
      best === null ||
      b.changeCounter > best.changeCounter ||
      (b.changeCounter === best.changeCounter && b.createdAtMs > best.createdAtMs)
    ) {
      best = b;
    }
  }
  return best;
}

/** The chain from `head` back through parent links that exist in `all` (head first). */
function ancestorChain(head: BackupRef, all: BackupRef[]): BackupRef[] {
  const byId = new Map(all.map((b) => [b.backupId, b]));
  const chain: BackupRef[] = [];
  let cur: BackupRef | undefined = head;
  const seen = new Set<string>();
  while (cur && !seen.has(cur.backupId)) {
    chain.push(cur);
    seen.add(cur.backupId);
    cur = cur.parentBackupId ? byId.get(cur.parentBackupId) : undefined;
  }
  return chain;
}

export function chooseRestore(local: LocalState, backups: BackupRef[]): RestoreDecision {
  const newest = newestVerified(backups);
  if (newest === null) return { action: "keep_local", reason: "no_verified_backup" };
  if (local.empty) return { action: "restore", reason: "local_empty" };

  const chain = ancestorChain(newest, backups.filter((b) => b.verified));
  const atLocal = local.lastBackupId ? chain.find((b) => b.backupId === local.lastBackupId) : undefined;

  // Local is a safe ancestor only if it sits on the newest backup's chain AND has not changed
  // since that point (same change counter), and the newest is at least as new.
  if (atLocal && local.changeCounter === atLocal.changeCounter && newest.changeCounter >= atLocal.changeCounter) {
    if (newest.backupId === atLocal.backupId) return { action: "keep_local", reason: "up_to_date" };
    return { action: "restore", reason: "local_is_ancestor" };
  }
  return { action: "ask", reason: "diverged" };
}
