import { describe, it, expect } from "vitest";
import { verifyBackup, checksumMatches, rowCountsMatch } from "../../src/lib/backup/verify";

describe("checksumMatches", () => {
  it("is true only for equal non-empty checksums", () => {
    expect(checksumMatches("abc", "abc")).toBe(true);
    expect(checksumMatches("abc", "abd")).toBe(false);
    expect(checksumMatches("", "")).toBe(false);
    expect(checksumMatches("", "abc")).toBe(false);
  });
});

describe("rowCountsMatch", () => {
  it("matches identical maps regardless of key order", () => {
    expect(rowCountsMatch({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
  });
  it("fails on a differing value, a missing key, or an extra key", () => {
    expect(rowCountsMatch({ a: 1 }, { a: 2 })).toBe(false);
    expect(rowCountsMatch({ a: 1, b: 2 }, { a: 1 })).toBe(false);
    expect(rowCountsMatch({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(rowCountsMatch({ a: 1 }, { b: 1 })).toBe(false);
  });
});

describe("verifyBackup precedence", () => {
  const good = { declaredChecksum: "cs", actualChecksum: "cs", declaredRowCounts: { a: 1 }, restoredRowCounts: { a: 1 }, truncated: false };
  it("verifies a good backup", () => {
    expect(verifyBackup(good)).toEqual({ verified: true });
  });
  it("reports truncated before checksum, and checksum before row counts", () => {
    expect(verifyBackup({ ...good, truncated: true, actualChecksum: "x", restoredRowCounts: { a: 9 } })).toEqual({ verified: false, reason: "truncated" });
    expect(verifyBackup({ ...good, actualChecksum: "x", restoredRowCounts: { a: 9 } })).toEqual({ verified: false, reason: "checksum_mismatch" });
    expect(verifyBackup({ ...good, restoredRowCounts: { a: 9 } })).toEqual({ verified: false, reason: "row_count_mismatch" });
  });
  it("fails an empty declared checksum even if actual is also empty", () => {
    expect(verifyBackup({ ...good, declaredChecksum: "", actualChecksum: "" })).toEqual({ verified: false, reason: "checksum_mismatch" });
  });
});
