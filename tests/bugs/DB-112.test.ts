// DB-112: a backup upload interrupted by closing the tab must not count. While a backup is
// pending (not yet verified), sending is blocked; on reopen the backup resumes and, once
// verified, sending is allowed again.
import { describe, it, expect } from "vitest";
import { backupSendBlocked } from "../../src/lib/backup/send-readiness";

const NOW = 1_700_000_000_000;

describe("DB-112 interrupted upload blocks sending until verified", () => {
  it("blocks sending while an upload is pending", () => {
    const r = backupSendBlocked({ lastVerifiedAtMs: NOW - 1000, pendingUpload: true }, NOW);
    expect(r.blocked).toBe(true);
    expect(r.reason).toBe("backup_pending");
  });

  it("allows sending once the resumed upload is verified", () => {
    const r = backupSendBlocked({ lastVerifiedAtMs: NOW, pendingUpload: false }, NOW);
    expect(r.blocked).toBe(false);
  });
});
