/**
 * Performance budgets (UI-92). Checked on the production build with seeded volume by the
 * `performance` rung of verify:full. LCP <= 2.5 s, INP <= 200 ms, JS <= 200 KB gzip/route.
 */
export const BUDGETS = {
  lcpMs: 2500,
  inpMs: 200,
  jsKbGzip: 200,
} as const;

export interface Metrics {
  lcpMs: number;
  inpMs: number;
  jsKbGzip: number;
}

export function withinBudget(m: Metrics): { ok: boolean; over: string[] } {
  const over: string[] = [];
  if (m.lcpMs > BUDGETS.lcpMs) over.push("lcpMs");
  if (m.inpMs > BUDGETS.inpMs) over.push("inpMs");
  if (m.jsKbGzip > BUDGETS.jsKbGzip) over.push("jsKbGzip");
  return { ok: over.length === 0, over };
}
