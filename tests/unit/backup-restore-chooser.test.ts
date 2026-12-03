import { describe, it, expect } from "vitest";
import { chooseRestore, newestVerified, type BackupRef, type LocalState } from "../../src/lib/backup/restore-chooser";

const ref = (o: Partial<BackupRef> & { backupId: string; changeCounter: number }): BackupRef => ({
  deviceId: "A",
  parentBackupId: null,
  verified: true,
  createdAtMs: o.changeCounter,
  ...o,
});

describe("newestVerified", () => {
  it("ignores unverified backups and picks the highest counter", () => {
    expect(newestVerified([ref({ backupId: "a", changeCounter: 5, verified: false }), ref({ backupId: "b", changeCounter: 3 })])?.backupId).toBe("b");
  });
  it("breaks a counter tie by newest createdAt", () => {
    const got = newestVerified([
      ref({ backupId: "a", changeCounter: 5, createdAtMs: 100 }),
      ref({ backupId: "b", changeCounter: 5, createdAtMs: 200 }),
    ]);
    expect(got?.backupId).toBe("b");
  });
  it("returns null when nothing is verified", () => {
    expect(newestVerified([ref({ backupId: "a", changeCounter: 5, verified: false })])).toBeNull();
  });
});

describe("chooseRestore edges", () => {
  it("asks when local sits on the chain but has changed since its last backup", () => {
    const local: LocalState = { empty: false, changeCounter: 105, deviceId: "A", lastBackupId: "b4" };
    const backups = [ref({ backupId: "b4", changeCounter: 100 }), ref({ backupId: "b5", changeCounter: 110, parentBackupId: "b4" })];
    // local.changeCounter (105) !== b4.changeCounter (100) → diverged
    expect(chooseRestore(local, backups)).toEqual({ action: "ask", reason: "diverged" });
  });

  it("asks when local's lastBackupId is not on the newest chain", () => {
    const local: LocalState = { empty: false, changeCounter: 100, deviceId: "A", lastBackupId: "bX" };
    const backups = [ref({ backupId: "b4", changeCounter: 100 }), ref({ backupId: "b5", changeCounter: 110, parentBackupId: "b4" })];
    expect(chooseRestore(local, backups)).toEqual({ action: "ask", reason: "diverged" });
  });

  it("restores when local is a mid-chain ancestor of the newest backup", () => {
    const local: LocalState = { empty: false, changeCounter: 100, deviceId: "A", lastBackupId: "b4" };
    const backups = [
      ref({ backupId: "b4", changeCounter: 100 }),
      ref({ backupId: "b5", changeCounter: 110, parentBackupId: "b4" }),
      ref({ backupId: "b6", changeCounter: 120, parentBackupId: "b5" }),
    ];
    expect(chooseRestore(local, backups)).toEqual({ action: "restore", reason: "local_is_ancestor" });
  });
});
