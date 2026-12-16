// CT-1 suppression-write (D184): BP-11's real suppress() (src/lib/suppression/suppress.ts) passes
// the same conformance suite as the fake, read back through BP-05a's real checker. The suite
// names workspaces "ws_1" and "ws_2"; a founder's database holds one workspace in v1 (D118) and
// suppression has no workspace column (GC-D1), so both labels map to the database's workspace,
// which the audit row needs (tests-ahead adapter, D441).
import { suppressionWriteConformance } from "../../support/contracts/suppression";
import { openMemoryDb } from "../../support/db";
import { wsOf } from "../../support/outreach";
import { createSuppressionChecker } from "../../support/seams";
import { createSuppressor } from "@/lib/suppression/suppress";
import type { SuppressionChecker, Suppressor } from "@/lib/contracts/suppression";

/** The real suppressor's own method names (GC-D4: the suite looks for any removal path). */
function methodNames(o: object): string[] {
  return [...Object.keys(o), ...Object.getOwnPropertyNames(Object.getPrototypeOf(o))].filter((k) => k !== "constructor");
}

suppressionWriteConformance("real suppress() on PGlite (BP-11)", async () => {
  const db = await openMemoryDb();
  const ws = await wsOf(db);
  const real = createSuppressor(db);
  const realChecker = createSuppressionChecker(db);
  const suppressor: Suppressor & Record<string, unknown> = { suppress: (_label, target, reason) => real.suppress(ws, target, reason) };
  for (const name of methodNames(real)) if (!(name in suppressor)) suppressor[name] = (real as unknown as Record<string, unknown>)[name];
  const checker: SuppressionChecker = { isSuppressed: (_label, target) => realChecker.isSuppressed(ws, target) };
  return { checker, suppressor };
});
