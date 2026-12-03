/**
 * Pre-migration backup hook (DB-109). Wired into openDatabase's beforeMigrate: before a
 * schema upgrade runs on an existing database, a verified backup is made first; if that
 * backup fails, the hook throws so the migration waits and the old version keeps working.
 * Fresh databases (first migration) have nothing to back up, so they are skipped by default.
 */
export interface PreMigrationManager {
  backupNow(): Promise<{ ok: boolean; code?: string }>;
}

export function preMigrationBackup(
  manager: PreMigrationManager,
  opts: { shouldBackup?: (version: number) => boolean } = {},
): (version: number) => Promise<void> {
  const shouldBackup = opts.shouldBackup ?? ((version: number) => version > 1);
  return async (version: number) => {
    if (!shouldBackup(version)) return;
    const r = await manager.backupNow();
    if (!r.ok) {
      throw new Error(`pre-migration backup failed (${r.code ?? "unknown"}); update paused, your data is safe`);
    }
  };
}
