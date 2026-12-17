// BP-14's seam to BP-11's suppress() (D203 contracts wave, D493). The app calls
// provider("suppression-write"), which BP-11 registers with the app's database; until it does,
// the fail-closed default throws NotBuiltError and the caller has already cancelled the person's
// steps, so nothing more goes to them. Outside a browser (the test runner, which hands each action
// its own database) BP-11's module is loaded by path at run time, so the post-merge tests use the
// real suppress() without a static import that would not compile before BP-11 merges.
// D241 (#170): in the app the provider is the one that also adds the opt-out to the add-only Drive
// keep file (D218), so keep the browser path on provider("suppression-write"); a direct
// createSuppressor(db) here would skip Drive (tests/unit/linkedin-optout-drive.test.ts).
import type { SuppressionReason, SuppressionTarget, Suppressor } from "../contracts/suppression";
import { provider } from "../contracts/providers";

type Q = { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> };
type SuppressModule = { createSuppressor(db: Q): Suppressor };

const REAL_SUPPRESS = ["..", "suppression", "suppress.ts"].join("/");

async function loadRealSuppress(): Promise<SuppressModule | null> {
  if (typeof window !== "undefined") return null;
  try {
    const href = new URL(REAL_SUPPRESS, import.meta.url).href;
    const m = (await import(/* webpackIgnore: true */ /* @vite-ignore */ href)) as Partial<SuppressModule>;
    return typeof m.createSuppressor === "function" ? (m as SuppressModule) : null;
  } catch {
    return null;
  }
}

/** Suppresses a target for good (GC-D1); throws NotBuiltError until BP-11 is wired. */
export async function suppressTarget(db: Q, ws: string, target: SuppressionTarget, reason: SuppressionReason): Promise<void> {
  const real = await loadRealSuppress();
  if (real) return real.createSuppressor(db).suppress(ws, target, reason);
  return provider("suppression-write").suppress(ws, target, reason);
}
