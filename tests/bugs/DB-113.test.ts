// DB-113: Drive storage full / Drive API error must surface, not stop backups silently; and
// 24 h without a verified backup blocks sending. The Drive 403 storageQuotaExceeded maps to a
// typed quota_full result; the staleness gate blocks at 24 h.
import { describe, it, expect } from "vitest";
import { DriveBackupStore } from "../../src/lib/backup/drive";
import { backupSendBlocked, BACKUP_STALE_BLOCK_MS } from "../../src/lib/backup/send-readiness";
import type { GoogleToken } from "../../src/lib/auth/token";

const NOW = 1_700_000_000_000;
const token: GoogleToken = { accessToken: "ya29.X", scopes: [], email: "f@example.com", expiresAtMs: NOW + 3_600_000 };
const quotaResponse = {
  error: { code: 403, message: "The user's Drive storage quota has been exceeded.", errors: [{ reason: "storageQuotaExceeded", domain: "global" }] },
};

describe("DB-113 Drive-full surfaces; 24 h without a verified backup blocks sending", () => {
  it("maps a 403 storageQuotaExceeded to a typed quota_full result", async () => {
    const store = new DriveBackupStore({ transport: () => quotaResponse, getToken: () => token, nowMs: () => NOW });
    const r = await store.upload("backup-0001.enc", new Uint8Array([1]));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("quota_full");
  });

  it("blocks sending exactly at 24 h without a verified backup", () => {
    const justUnder = backupSendBlocked({ lastVerifiedAtMs: NOW - (BACKUP_STALE_BLOCK_MS - 1000), pendingUpload: false }, NOW);
    expect(justUnder.blocked).toBe(false);
    const atLimit = backupSendBlocked({ lastVerifiedAtMs: NOW - BACKUP_STALE_BLOCK_MS, pendingUpload: false }, NOW);
    expect(atLimit.blocked).toBe(true);
    expect(atLimit.reason).toBe("backup_stale");
  });

  it("blocks sending when there has never been a verified backup", () => {
    const r = backupSendBlocked({ lastVerifiedAtMs: null, pendingUpload: false }, NOW);
    expect(r.blocked).toBe(true);
    expect(r.reason).toBe("no_verified_backup");
  });
});
