// Contracts wave CT-W (D203): where each home prompt registers its real module, one line per
// provider inside registerRealProviders(), e.g. `provide("approvals-read", createApprovalsReader());`
// (BP-09, importing `provide` from "./providers"). The app shell calls registerRealProviders()
// once at start (src/components/GtmApp.tsx). Empty until the first home prompt merges;
// lines appended by two branches merge trivially. tests/unit/contracts/providers.test.ts checks
// that every provider whose home prompt is logged passing is registered here.

import type { PgClient } from "../db/client";
import { provide, NOT_BUILT } from "./providers";
import { createSuppressionChecker } from "../suppression/check";
import { proofPolicy } from "../research/proof-policy";
import type { Db } from "../db/open";

// BP-06/07 modules load on first use, so the first-load bundle stays within its budget (UI-92).
const events = () => import("../learning/events");
const legal = () => import("../compliance/legal-identity");
const approvalsRead = () => import("../approval/read");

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
  // BP-06: the real append-only learning log; no database yet = the not-built refusal (fail closed).
  provide("events-append", {
    append: async (ws, e) => (appDb ? (await events()).createEventLog(appDb).append(ws, e) : NOT_BUILT["events-append"].append(ws, e)),
    list: async (ws, f) => (appDb ? (await events()).createEventLog(appDb).list(ws, f) : []),
  });
  // BP-06: the one draft-input query (no database yet = nothing to draft) and the proof permission function.
  provide("draft-input", {
    forAccount: async (ws, accountId) => (appDb ? (await import("../research/draft-input")).createDraftInputReader(appDb).forAccount(ws, accountId) : null),
  });
  provide("proof-policy", proofPolicy);
  // BP-07: the real legal identity reader; no database yet = no identity, so nothing sends (GC-F2).
  provide("legal-identity-read", {
    current: async (ws) => (appDb ? (await legal()).createLegalIdentityReader(appDb).current(ws) : null),
    missing: async (ws) => (appDb ? (await legal()).createLegalIdentityReader(appDb).missing(ws) : NOT_BUILT["legal-identity-read"].missing(ws)),
  });
  // BP-09: approvals are read from the database; nothing is approved until it is open (fail closed).
  provide("approvals-read", {
    live: async (ws, subject) => (appDb ? (await approvalsRead()).createApprovalsReader(appDb).live(ws, subject) : null),
    coversCurrentContent: async (ws, subject, hash) => (appDb ? (await approvalsRead()).createApprovalsReader(appDb).coversCurrentContent(ws, subject, hash) : false),
  });
  // BP-09: founder notifications go to notifications_outbox once storage is open.
  const notifier = async () => {
    if (!appDb?.writeInfra) throw new Error("storage is not open yet");
    return (await import("../notify/notify")).createFounderNotifier(appDb as Db);
  };
  provide("notify-founder", {
    notify: async (ws, n) => (await notifier()).notify(ws, n),
    unread: async (ws) => (appDb?.writeInfra ? (await notifier()).unread(ws) : []),
    markRead: async (ws, id) => (await notifier()).markRead(ws, id),
  });
}
