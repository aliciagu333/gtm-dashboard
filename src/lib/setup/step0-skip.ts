/**
 * "Skip for now" at setup's Step 0 (D269): remembered for this visit only, like the Claude step,
 * so a later visit asks again. It opens no gate: research still waits for Step 0 (isStep0Done).
 */
const skipKey = (ws: string): string => `gtm.setup.step0.skipped:${ws}`;
/** Kept in memory too, for a browser that refuses session storage. */
const skippedHere = new Set<string>();

export function skipStep0(ws: string): void {
  skippedHere.add(ws);
  try {
    sessionStorage.setItem(skipKey(ws), "1");
  } catch {
    // Storage is blocked: the in-memory note covers this page.
  }
}

export function step0Skipped(ws: string): boolean {
  if (skippedHere.has(ws)) return true;
  try {
    return sessionStorage.getItem(skipKey(ws)) === "1";
  } catch {
    return false;
  }
}
