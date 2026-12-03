import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { memoryDrive, restoreAndCount } from "../support/backup";
import { BackupManager } from "../../src/lib/backup/manager";
import { DriveBackupStore } from "../../src/lib/backup/drive";
import { backupSendBlocked, BACKUP_STALE_BLOCK_MS } from "../../src/lib/backup/send-readiness";
import type { GoogleToken } from "../../src/lib/auth/token";

const NOW = 1_700_000_000_000;
const token: GoogleToken = { accessToken: "ya29.X", scopes: [], email: "f@example.com", expiresAtMs: NOW + 3_600_000 };

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

function manager(db: Db, transport: ReturnType<typeof memoryDrive>["transport"], now = () => NOW) {
  const store = new DriveBackupStore({ transport, getToken: () => token, nowMs: now });
  return new BackupManager({ db, store, deviceId: "dev-A", nowMs: now, restoreAndCount });
}

describe("BP-01b backup writer, verifier and retention", () => {
  it("a backup counts only after it has been read back, checksum-matched and test-restored", async () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "a backup counts only after it has been read back, checksum-matched and test-restored"
    db = await openMemoryDb();
    const m = manager(db, memoryDrive().transport);
    const out = await m.backupNow();
    expect(out.ok).toBe(true);
    const chip = await m.chip();
    expect(chip.state).toBe("backed_up");
    expect((await m.listVerified()).length).toBe(1);
  });

  it("a truncated backup is marked failed and the previous verified backup stays current", async () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "the previous verified backup stays current"
    db = await openMemoryDb();
    const opts = { truncate: false };
    const m = manager(db, memoryDrive(opts).transport);
    expect((await m.backupNow()).ok).toBe(true);
    const goodCount = (await m.listVerified()).length;

    // Make a local change, then a corrupted upload.
    await db.writeOnce("local-change", async (tx) => {
      await tx.query("insert into settings_local(name, value) values ('x', '1'::jsonb)");
    });
    opts.truncate = true;
    const bad = await m.backupNow();

    expect(bad.ok).toBe(false);
    expect((await m.listVerified()).length).toBe(goodCount); // no new verified backup
    const chip = await m.chip();
    expect(chip.state).toBe("not_backed_up"); // current data is not backed up
    expect(chip.text.toLowerCase()).toContain("not backed up");
  });

  it("Drive-full fails the backup, and 24 h without a verified backup sets the send-blocked flag", async () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "the send-blocked flag is set"
    db = await openMemoryDb();
    const m = manager(db, memoryDrive({ quota: true }).transport);
    const out = await m.backupNow();
    expect(out.ok).toBe(false);
    expect(out.code).toBe("quota_full");

    expect(backupSendBlocked({ lastVerifiedAtMs: null, pendingUpload: false }, NOW).blocked).toBe(true);
    expect(backupSendBlocked({ lastVerifiedAtMs: NOW - BACKUP_STALE_BLOCK_MS, pendingUpload: false }, NOW).reason).toBe(
      "backup_stale",
    );
  });
});
