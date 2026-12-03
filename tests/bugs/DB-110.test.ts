// DB-110: a backup is never auto-restored over newer local data. Restore is automatic only
// when local is empty, or local is a proven ancestor of the newest verified backup; two
// histories that diverged (e.g. local counter 120 vs a 100-counter backup from another
// device) are never auto-merged — the founder is shown a comparison and chooses.
import { describe, it, expect } from "vitest";
import { chooseRestore, type BackupRef, type LocalState } from "../../src/lib/backup/restore-chooser";

const ref = (o: Partial<BackupRef> & { backupId: string; changeCounter: number }): BackupRef => ({
  deviceId: "A",
  parentBackupId: null,
  verified: true,
  createdAtMs: o.changeCounter,
  ...o,
});

describe("DB-110 restore never overwrites newer/diverged local data", () => {
  it("refuses auto-restore and asks when local (120) diverges from a 100-counter backup", () => {
    const local: LocalState = { empty: false, changeCounter: 120, deviceId: "A", lastBackupId: "b-local" };
    const backups = [ref({ backupId: "b4", changeCounter: 100, deviceId: "B", parentBackupId: "b3" })];
    expect(chooseRestore(local, backups)).toEqual({ action: "ask", reason: "diverged" });
  });

  it("auto-restores when local is empty (new / wiped browser)", () => {
    const local: LocalState = { empty: true, changeCounter: 0, deviceId: "A", lastBackupId: null };
    const backups = [ref({ backupId: "b4", changeCounter: 100 })];
    expect(chooseRestore(local, backups)).toEqual({ action: "restore", reason: "local_empty" });
  });

  it("auto-restores when local is a strict ancestor of the newest backup", () => {
    const local: LocalState = { empty: false, changeCounter: 100, deviceId: "A", lastBackupId: "b4" };
    const backups = [
      ref({ backupId: "b4", changeCounter: 100, deviceId: "A" }),
      ref({ backupId: "b5", changeCounter: 110, deviceId: "B", parentBackupId: "b4" }),
    ];
    expect(chooseRestore(local, backups)).toEqual({ action: "restore", reason: "local_is_ancestor" });
  });

  it("keeps local when there is no verified backup", () => {
    const local: LocalState = { empty: false, changeCounter: 5, deviceId: "A", lastBackupId: null };
    const backups = [ref({ backupId: "b1", changeCounter: 100, verified: false })];
    expect(chooseRestore(local, backups)).toEqual({ action: "keep_local", reason: "no_verified_backup" });
  });

  it("keeps local when it is already at the newest backup (up to date)", () => {
    const local: LocalState = { empty: false, changeCounter: 110, deviceId: "A", lastBackupId: "b5" };
    const backups = [ref({ backupId: "b5", changeCounter: 110, deviceId: "A" })];
    expect(chooseRestore(local, backups)).toEqual({ action: "keep_local", reason: "up_to_date" });
  });
});
