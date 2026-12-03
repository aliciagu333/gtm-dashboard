// DB-111: a corrupted or partial backup is never accepted as good. A backup counts only
// after its checksum matches AND a test-restore reproduces the same row counts. A truncated
// upload, a checksum mismatch, or a row-count mismatch all fail verification.
import { describe, it, expect } from "vitest";
import { verifyBackup } from "../../src/lib/backup/verify";

const base = {
  declaredChecksum: "abc123",
  actualChecksum: "abc123",
  declaredRowCounts: { workspaces: 1, memberships: 1, settings_local: 2 },
  restoredRowCounts: { workspaces: 1, memberships: 1, settings_local: 2 },
  truncated: false,
};

describe("DB-111 corrupted/partial backup fails verification", () => {
  it("verifies a complete, checksum-matched, row-count-matched backup", () => {
    expect(verifyBackup(base)).toEqual({ verified: true });
  });

  it("fails a truncated backup", () => {
    expect(verifyBackup({ ...base, truncated: true })).toEqual({ verified: false, reason: "truncated" });
  });

  it("fails on a checksum mismatch", () => {
    expect(verifyBackup({ ...base, actualChecksum: "deadbeef" })).toEqual({
      verified: false,
      reason: "checksum_mismatch",
    });
  });

  it("fails when restored row counts differ from the declared counts", () => {
    expect(verifyBackup({ ...base, restoredRowCounts: { ...base.restoredRowCounts, settings_local: 1 } })).toEqual({
      verified: false,
      reason: "row_count_mismatch",
    });
  });
});
