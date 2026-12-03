/**
 * Backup verification (DB-111, mutation-tested safety core). A backup counts as verified
 * only after it has been read back from Drive, its checksum matches, and a test-restore into
 * a throwaway database reproduces the same row counts. Pure decision logic; the I/O (dump,
 * upload, download, in-memory restore) lives in the manager.
 */
export interface VerifyInput {
  declaredChecksum: string;
  actualChecksum: string;
  declaredRowCounts: Record<string, number>;
  restoredRowCounts: Record<string, number>;
  truncated: boolean;
}

export type VerifyReason = "truncated" | "checksum_mismatch" | "row_count_mismatch";
export type VerifyResult = { verified: true } | { verified: false; reason: VerifyReason };

/** Two checksums match only if they are equal and non-empty. */
export function checksumMatches(expected: string, actual: string): boolean {
  return expected.length > 0 && expected === actual;
}

/** Row counts match only if they cover exactly the same tables with equal counts. */
export function rowCountsMatch(a: Record<string, number>, b: Record<string, number>): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const k of aKeys) {
    if (!(k in b)) return false;
    if (a[k] !== b[k]) return false;
  }
  return true;
}

export function verifyBackup(input: VerifyInput): VerifyResult {
  if (input.truncated) return { verified: false, reason: "truncated" };
  if (!checksumMatches(input.declaredChecksum, input.actualChecksum)) {
    return { verified: false, reason: "checksum_mismatch" };
  }
  if (!rowCountsMatch(input.declaredRowCounts, input.restoredRowCounts)) {
    return { verified: false, reason: "row_count_mismatch" };
  }
  return { verified: true };
}
