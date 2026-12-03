/**
 * Restore on launch (ARCHITECTURE_V2_INTEGRITY §3, DB-110, DB-103). The app auto-restores
 * only when it is safe (local empty, or local a proven ancestor of the newest verified
 * backup); otherwise it never overwrites — it offers a comparison. A wiped browser with a
 * verified backup restores automatically and says "Restored from backup (time)".
 */
import { chooseRestore, newestVerified, type BackupRef, type LocalState, type RestoreDecision } from "./restore-chooser";
import { relativeAgo } from "./chip";
import type { DriveBackupStore } from "./drive";

export interface RestoreDeps {
  store: DriveBackupStore;
  getLocalState: () => Promise<LocalState>;
  listVerifiedBackups: () => Promise<BackupRef[]>;
  /** Replace the live database with these bytes (the app then reloads). */
  restoreBytes: (bytes: Uint8Array) => Promise<void>;
  nowMs: () => number;
}

export interface AutoRestoreResult {
  restored: boolean;
  message?: string;
  decision: RestoreDecision;
}

export class RestoreService {
  constructor(private readonly deps: RestoreDeps) {}

  async decideOnLaunch(): Promise<RestoreDecision> {
    const [local, backups] = await Promise.all([this.deps.getLocalState(), this.deps.listVerifiedBackups()]);
    return chooseRestore(local, backups);
  }

  async autoRestoreIfSafe(): Promise<AutoRestoreResult> {
    const backups = await this.deps.listVerifiedBackups();
    const local = await this.deps.getLocalState();
    const decision = chooseRestore(local, backups);
    if (decision.action !== "restore") return { restored: false, decision };

    const newest = newestVerified(backups);
    if (!newest || !newest.driveFileId) return { restored: false, decision };

    const down = await this.deps.store.download(newest.driveFileId);
    if (!down.ok) return { restored: false, decision };

    await this.deps.restoreBytes(down.value.bytes);
    return { restored: true, message: `Restored from backup (${relativeAgo(newest.createdAtMs, this.deps.nowMs())})`, decision };
  }
}
