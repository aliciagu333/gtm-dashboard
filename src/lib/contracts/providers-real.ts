// Contracts wave CT-W (D203): where each home prompt registers its real module, one line per
// provider inside registerRealProviders(), e.g. `provide("approvals-read", createApprovalsReader());`
// (BP-09, importing `provide` from "./providers"). The app shell calls registerRealProviders()
// once at start (src/components/GtmApp.tsx). Empty until the first home prompt merges;
// lines appended by two branches merge trivially. tests/unit/contracts/providers.test.ts checks
// that every provider whose home prompt is logged passing is registered here.

import type { PgClient } from "../db/client";
import { provide } from "./providers";
import { createSuppressionChecker } from "../suppression/check";
import { createMeetingsReader } from "../meetings/read";
import type { Db } from "../db/open";
import type { LearningCanary } from "./learning-canary";
import { NOT_BUILT } from "./providers";

let registeredOnce = false;
let appDb: Pick<PgClient, "query"> | null = null;

/** The app shell hands over its database once it is open; until then providers that read it
 * stay fail-closed (a suppression check answers "suppressed"). */
export function setRealProvidersDb(db: Pick<PgClient, "query"> | null): void {
  appDb = db;
}

/** The open app database when it can write (a Db), else null: writers stay fail-closed. */
function writableDb(): Db | null {
  return appDb && typeof (appDb as Partial<Db>).writeOnce === "function" ? (appDb as Db) : null;
}

export function registerRealProviders(): void {
  if (registeredOnce) return;
  registeredOnce = true;
  // Home prompts add their provide(...) lines here.
  // BP-05a (GC-D3): the real suppression check; no database yet = suppressed (fail closed).
  provide("suppression-check", {
    isSuppressed: async (ws, target) => (appDb ? createSuppressionChecker(appDb).isSuppressed(ws, target) : true),
  });
  // BP-19 (LG-4, LG-5): the real canary; no database yet = the fail-closed default (nothing
  // starts, share 0, every health check says roll back).
  const off = NOT_BUILT["learning-canary"];
  // Loaded on first use so the learning code stays out of every page's first-load bundle (UI-92).
  const real = async (db: Db): Promise<LearningCanary> => (await import("../learning/canary")).createLearningCanary(db);
  provide("learning-canary", {
    start: (ws, change, share) => {
      const db = writableDb();
      return db ? real(db).then((c) => c.start(ws, change, share)) : off.start(ws, change, share);
    },
    share: (ws, bucket) => {
      const db = writableDb();
      return db ? real(db).then((c) => c.share(ws, bucket)) : off.share(ws, bucket);
    },
    // LG-5 thresholds (same rule as src/lib/learning/canary.ts shouldRollback; null = unknown).
    shouldRollback: (h) =>
      writableDb() === null
        ? off.shouldRollback(h)
        : (h.bounceRate !== null && h.bounceRate > 0.01) ||
          (h.complaintRate !== null && h.complaintRate >= 0.001) ||
          (h.ownerRejectRateDelta !== null && h.ownerRejectRateDelta >= 0.15) ||
          (h.probWorse !== null && h.probWorse >= 0.9),
    rollback: (ws, changeId, reason) => {
      const db = writableDb();
      return db ? real(db).then((c) => c.rollback(ws, changeId, reason)) : off.rollback(ws, changeId, reason);
    },
  });
  // BP-16: the meetings captured from booking emails; no database yet = no meetings.
  provide("meetings-read", {
    between: async (ws, from, to) => (appDb ? createMeetingsReader(appDb).between(ws, from, to) : []),
    forAccount: async (ws, accountId) => (appDb ? createMeetingsReader(appDb).forAccount(ws, accountId) : []),
  });
}
