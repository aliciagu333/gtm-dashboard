/**
 * DB-103 (Safari 7-day purge groundwork): on launch the app asks "is local data missing or
 * older than the latest verified backup?" BP-01b uses this to auto-restore. With no backup
 * yet, local is never "stale".
 */
export interface BackupStalenessInput {
  localEmpty: boolean;
  localChangeCounter: number;
  backupChangeCounter: number | null;
}

export function localIsStaleVersusBackup(input: BackupStalenessInput): boolean {
  if (input.backupChangeCounter === null) return false;
  if (input.localEmpty) return true;
  return input.localChangeCounter < input.backupChangeCounter;
}
