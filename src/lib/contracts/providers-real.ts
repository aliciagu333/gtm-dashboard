// Contracts wave CT-W (D203): where each home prompt registers its real module, one line per
// provider inside registerRealProviders(), e.g. `provide("approvals-read", createApprovalsReader());`
// (BP-09, importing `provide` from "./providers"). The app shell calls registerRealProviders()
// once at start (src/components/GtmApp.tsx). Empty until the first home prompt merges;
// lines appended by two branches merge trivially. tests/unit/contracts/providers.test.ts checks
// that every provider whose home prompt is logged passing is registered here.

import type { PgClient } from "../db/client";
import { provide } from "./providers";
import { createSuppressionChecker } from "../suppression/check";
import { createDealsReader } from "../pipeline/deals";
import { createMeetingsReader } from "../meetings/read";

let registeredOnce = false;
let appDb: Pick<PgClient, "query"> | null = null;

/** The app shell hands over its database once it is open; until then providers that read it
 * stay fail-closed (a suppression check answers "suppressed"). */
export function setRealProvidersDb(db: Pick<PgClient, "query"> | null): void {
  appDb = db;
}

export function registerRealProviders(): void {
  if (registeredOnce) return;
  registeredOnce = true;
  // Home prompts add their provide(...) lines here.
  // BP-05a (GC-D3): the real suppression check; no database yet = suppressed (fail closed).
  provide("suppression-check", {
    isSuppressed: async (ws, target) => (appDb ? createSuppressionChecker(appDb).isSuppressed(ws, target) : true),
  });
  // BP-16: the meetings captured from booking emails; no database yet = no meetings.
  provide("meetings-read", {
    between: async (ws, from, to) => (appDb ? createMeetingsReader(appDb).between(ws, from, to) : []),
    forAccount: async (ws, accountId) => (appDb ? createMeetingsReader(appDb).forAccount(ws, accountId) : []),
  });
  // BP-17: the deals created when an outcome is confirmed as qualified; no database yet = no deals.
  provide("deals-read", {
    open: async (ws) => (appDb ? createDealsReader(appDb).open(ws) : []),
    forAccount: async (ws, accountId) => (appDb ? createDealsReader(appDb).forAccount(ws, accountId) : []),
  });
}
