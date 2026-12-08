/**
 * The regression gate (BP-20, F-X-10): blocks when a case that passed in the baseline fails or
 * disappears. Pure and browser-safe, so CI (./gate) and the in-browser check
 * (./browser-regression, D557) use this one copy (CC-09).
 */
export interface CaseResult {
  caseId: string;
  pass: boolean;
}

export function regressionGate({ baseline, current }: { baseline: readonly CaseResult[]; current: readonly CaseResult[] }): { blocked: boolean; dropped: string[] } {
  const now = new Map(current.map((c) => [c.caseId, c.pass]));
  const dropped = baseline.filter((b) => b.pass && now.get(b.caseId) !== true).map((b) => b.caseId);
  return { blocked: dropped.length > 0, dropped };
}
