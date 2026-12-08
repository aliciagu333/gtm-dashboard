// Contracts wave CT-W (D203): where each home prompt registers its real module, one line per
// provider inside registerRealProviders(), e.g. `provide("approvals-read", createApprovalsReader());`
// (BP-09, importing `provide` from "./providers"). The app shell calls registerRealProviders()
// once at start (src/components/GtmApp.tsx). Empty until the first home prompt merges;
// lines appended by two branches merge trivially. tests/unit/contracts/providers.test.ts checks
// that every provider whose home prompt is logged passing is registered here.

import type { PgClient } from "../db/client";
import { provide } from "./providers";
import type { Db } from "../db/open";
import { createSuppressionChecker } from "../suppression/check";
import { createApprovalsReader } from "../approval/read";
import { createFounderNotifier } from "../notify/notify";

let registeredOnce = false;
let appDb: (Pick<PgClient, "query"> & Partial<Pick<Db, "writeInfra">>) | null = null;

/** The app shell hands over its database once it is open; until then providers that read it
 * stay fail-closed (a suppression check answers "suppressed"). */
export function setRealProvidersDb(db: (Pick<PgClient, "query"> & Partial<Pick<Db, "writeInfra">>) | null): void {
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
  // BP-09: approvals are read from the database; nothing is approved until it is open (fail closed).
  provide("approvals-read", {
    live: async (ws, subject) => (appDb ? createApprovalsReader(appDb).live(ws, subject) : null),
    coversCurrentContent: async (ws, subject, hash) => (appDb ? createApprovalsReader(appDb).coversCurrentContent(ws, subject, hash) : false),
  });
  // BP-09: founder notifications go to notifications_outbox once storage is open.
  const notifier = () => {
    if (!appDb?.writeInfra) throw new Error("storage is not open yet");
    return createFounderNotifier(appDb as Db);
  };
  provide("notify-founder", {
    notify: async (ws, n) => notifier().notify(ws, n),
    unread: async (ws) => (appDb?.writeInfra ? notifier().unread(ws) : []),
    markRead: async (ws, id) => notifier().markRead(ws, id),
  });
}
