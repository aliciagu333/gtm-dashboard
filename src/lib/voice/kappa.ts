/**
 * Cohen's kappa for two binary raters (EVALS E2, BP-07): agreement corrected for chance, so a
 * judge that always says "on voice" does not score its raw share of agreement. Returns 0 when
 * chance agreement is total (one class only on both sides) and NaN for no items.
 */
export function cohenKappa(a: readonly boolean[], b: readonly boolean[]): number {
  if (a.length !== b.length) throw new Error("cohenKappa: rater lists differ in length");
  const n = a.length;
  if (n === 0) return Number.NaN;
  let agree = 0;
  let aYes = 0;
  let bYes = 0;
  for (let i = 0; i < n; i++) {
    if (a[i] === b[i]) agree++;
    if (a[i]) aYes++;
    if (b[i]) bYes++;
  }
  const po = agree / n;
  const pe = (aYes / n) * (bYes / n) + ((n - aYes) / n) * ((n - bYes) / n);
  if (pe === 1) return 0;
  return (po - pe) / (1 - pe);
}
