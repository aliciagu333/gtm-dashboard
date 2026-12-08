// BP-14 test seam (D494) to modules that BP-11 builds in parallel (D203): its suppress()
// (src/lib/suppression/suppress.ts) and its opt-out keyword net (src/lib/compliance/optout.ts).
// They are loaded at run time by path so the BP-14 tests typecheck before BP-11 merges; the tests
// that use this seam are listed in tests/ci-exclusions.json `needsProvider` and run on main once
// BP-11 is passing (D202). Signatures as on tests-ahead/bp-11. Never change an assertion here.
import type { Suppressor } from "../../src/lib/contracts/suppression";

type Q = { query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }> };

const SRC = new URL("../../src/lib/", import.meta.url);
async function later<T>(rel: string): Promise<T> {
  return (await import(/* @vite-ignore */ new URL(rel, SRC).href)) as T;
}

interface SuppressMod {
  createSuppressor(db: Q): Suppressor;
}
interface OptOutMod {
  detectOptOut(m: { subject: string; body: string }): { optOut: boolean; by: "subject" | "keyword" | null };
}

const optout = await later<OptOutMod>("compliance/optout.ts");

/** BP-11's createSuppressor(db), loaded on first use. */
export function createSuppressor(db: Q): Suppressor {
  return {
    async suppress(ws, target, reason) {
      const m = await later<SuppressMod>("suppression/suppress.ts");
      return m.createSuppressor(db).suppress(ws, target, reason);
    },
  };
}

/** BP-11's detectOptOut (the EM-45 STOP keyword net shared by email and LinkedIn replies). */
export function detectOptOut(m: { subject: string; body: string }): { optOut: boolean; by: "subject" | "keyword" | null } {
  return optout.detectOptOut(m);
}
