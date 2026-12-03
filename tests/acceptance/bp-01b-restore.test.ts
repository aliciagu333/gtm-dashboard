import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { memoryDrive } from "../support/backup";
import { RestoreService } from "../../src/lib/backup/restore";
import { preMigrationBackup } from "../../src/lib/backup/pre-migration";
import { DriveBackupStore } from "../../src/lib/backup/drive";
import type { BackupRef, LocalState } from "../../src/lib/backup/restore-chooser";
import type { GoogleToken } from "../../src/lib/auth/token";

const NOW = 1_700_000_000_000;
const token: GoogleToken = { accessToken: "ya29.X", scopes: [], email: "f@example.com", expiresAtMs: NOW + 3_600_000 };
const ref = (o: Partial<BackupRef> & { backupId: string; changeCounter: number; driveFileId: string }): BackupRef => ({
  deviceId: "A",
  parentBackupId: null,
  verified: true,
  createdAtMs: o.changeCounter,
  ...o,
});

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-01b restore chooser, auto-restore and pre-migration backup", () => {
  it("auto-restore is refused and a comparison is offered when local (120) diverges from a backup (100)", async () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "auto-restore is refused and a comparison is offered"
    const drive = memoryDrive();
    const store = new DriveBackupStore({ transport: drive.transport, getToken: () => token, nowMs: () => NOW });
    const local: LocalState = { empty: false, changeCounter: 120, deviceId: "A", lastBackupId: null };
    const svc = new RestoreService({
      store,
      getLocalState: async () => local,
      listVerifiedBackups: async () => [ref({ backupId: "b4", changeCounter: 100, deviceId: "B", driveFileId: "drv_1" })],
      restoreBytes: async () => {},
      nowMs: () => NOW,
    });
    const r = await svc.autoRestoreIfSafe();
    expect(r.restored).toBe(false);
    expect(r.decision).toEqual({ action: "ask", reason: "diverged" });
  });

  it("data is restored automatically on a wiped browser with a verified backup", async () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "data is restored automatically"
    const drive = memoryDrive();
    const store = new DriveBackupStore({ transport: drive.transport, getToken: () => token, nowMs: () => NOW });
    const up = await store.upload("backup-0050.enc", new Uint8Array([9, 9, 9]));
    expect(up.ok).toBe(true);
    const fileId = up.ok ? up.value.fileId : "";

    let restoredBytes: Uint8Array | null = null;
    const local: LocalState = { empty: true, changeCounter: 0, deviceId: "A", lastBackupId: null };
    const svc = new RestoreService({
      store,
      getLocalState: async () => local,
      listVerifiedBackups: async () => [ref({ backupId: "b50", changeCounter: 50, driveFileId: fileId })],
      restoreBytes: async (bytes) => {
        restoredBytes = bytes;
      },
      nowMs: () => NOW,
    });
    const r = await svc.autoRestoreIfSafe();
    expect(r.restored).toBe(true);
    expect(r.message).toContain("Restored from backup");
    expect(restoredBytes).not.toBeNull();
  });

  it("a verified backup is made first before a migration runs", async () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "a verified backup is made first"
    db = await openMemoryDb();
    let backups = 0;
    const hook = preMigrationBackup({ backupNow: async () => ({ ok: true, backupId: `b${++backups}` }) });
    await hook(2);
    expect(backups).toBe(1);
  });

  it("the migration waits when the pre-migration backup fails", async () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "the migration waits"
    const hook = preMigrationBackup({ backupNow: async () => ({ ok: false, code: "quota_full" }) });
    await expect(hook(2)).rejects.toThrow();
  });
});
