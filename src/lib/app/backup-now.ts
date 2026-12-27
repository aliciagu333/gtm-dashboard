/** "Back up now" (BP-01b, D273), loaded on demand: keeps this device's version if a comparison was open, backs up, and says how it went. */
import type { Db } from "@/lib/db/open";
import type { BackupManager } from "@/lib/backup/manager";
import type { LaunchNotesView } from "@/components/LaunchNotes";
import { withBackupLock } from "@/lib/backup/auto";
import { isQuotaExceededError } from "@/lib/db/client-errors";
import { QUOTA_MESSAGE } from "@/lib/db/write";
import { headerStatus, keepThisDevice } from "@/lib/recovery/launch";
import { nowMs } from "@/lib/clock";

const NO_NOTES: LaunchNotesView = { restored: null, hold: null, problem: null, paused: null, comparison: null, alert: null };

type SetNotes = (set: (prev: LaunchNotesView | null) => LaunchNotesView | null) => void;

/** Shows what is wrong with the newest backup, or clears that line. */
export async function showBackupProblem(db: Db, notes: SetNotes): Promise<void> {
  const h = await headerStatus(db, { nowMs: nowMs() });
  notes((prev) => (prev || h.problem ? { ...NO_NOTES, ...prev, problem: h.problem } : prev));
}

export async function runBackupNow(o: {
  manager: BackupManager;
  getDb: () => Db | null;
  comparison: LaunchNotesView["comparison"];
  notes: SetNotes;
  notice: (text: string | null) => void;
  refreshChip: () => Promise<void>;
}): Promise<void> {
  const db = o.getDb();
  let out: { ok: boolean };
  try {
    if (o.comparison && db) {
      await keepThisDevice(db, { backupId: o.comparison.backupId, changeCounter: o.comparison.backupChanges }, nowMs());
      o.notes((prev) => (prev ? { ...prev, comparison: null } : prev));
    }
    out = await withBackupLock(() => o.manager.backupNow());
  } catch (e) {
    // The device's storage is full: nothing was written; say so plainly (ARCHITECTURE_V2_INTEGRITY §3).
    o.notice(null);
    o.notes((prev) => ({ ...NO_NOTES, ...prev, alert: isQuotaExceededError(e) ? QUOTA_MESSAGE : "The backup couldn't start. Please try again." }));
    return;
  }
  await o.refreshChip();
  const now = o.getDb();
  if (now) await showBackupProblem(now, o.notes);
  o.notice(out.ok ? "Your work is backed up to your Google Drive." : "Backup didn't finish — see the status above.");
}
