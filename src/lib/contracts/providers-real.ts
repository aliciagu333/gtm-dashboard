// Contracts wave CT-W (D203): where each home prompt registers its real module, one line per
// provider inside registerRealProviders(), e.g. `provide("approvals-read", createApprovalsReader());`
// (BP-09, importing `provide` from "./providers"). The app shell calls registerRealProviders()
// once at start (src/components/GtmApp.tsx). Empty until the first home prompt merges;
// lines appended by two branches merge trivially. tests/unit/contracts/providers.test.ts checks
// that every provider whose home prompt is logged passing is registered here.

import { assertRealDb } from "../sample/guard";
import type { PgClient } from "../db/client";
import { provide, NOT_BUILT, NotBuiltError } from "./providers";
import { createSuppressionChecker } from "../suppression/check";
import type { Db } from "../db/open";
import type { LearningCanary } from "./learning-canary";
import { proofPolicy } from "../research/proof-policy";

// BP-06/07 modules load on first use, so the first-load bundle stays within its budget (UI-92).
const suppressorMod = () => import("../suppression/suppress");
const dealsMod = () => import("../pipeline/deals");
const meetingsMod = () => import("../meetings/read");
const events = () => import("../learning/events");
const legal = () => import("../compliance/legal-identity");
import type { GateDeps } from "../send/gate";
import type { SendGate } from "./send-gate";
const approvalsRead = () => import("../approval/read");

let registeredOnce = false;
let appDb: (Pick<PgClient, "query"> & Partial<Pick<Db, "writeInfra">>) | null = null;

/** The app's database when it can write (has the one write path), for suppression writes. */
function writableDb(): Db | null {
  return appDb && typeof (appDb as Partial<Db>).writeOnce === "function" ? (appDb as Db) : null;
}

type GateDepsGetter = () => Promise<GateDeps | null> | GateDeps | null;
let sendGateDeps: GateDepsGetter | null = null;

/** The app shell hands over how to read this tab's gate deps (operator flag, sending lock,
 * session, token, backup, zone, signed-in founder, clock) once sending is set up; until then
 * the send gate holds every item and has no room (fail closed). */
export function setRealSendGateDeps(getter: GateDepsGetter | null): void {
  sendGateDeps = getter;
}

/** The app shell hands over its database once it is open; until then providers that read it
 * stay fail-closed (a suppression check answers "suppressed"). */
export function setRealProvidersDb(db: (Pick<PgClient, "query"> & Partial<Pick<Db, "writeInfra">>) | null): void {
  // BP-24 (D571): the real providers (events, north star, lessons, keep store, suppression)
  // never read or write the sample database.
  assertRealDb(db, "The real workspace's records");
  appDb = db;
}

let appDrive: () => import("@/lib/backup/drive").DriveTransport | null = () => null;

/** BP-13: how to reach this tab's Drive (the add-only suppression file merged after a restore). */
export function setRealProvidersDrive(get: () => import("@/lib/backup/drive").DriveTransport | null): void {
  appDrive = get;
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
  // BP-15: triaged replies (BP-19, BP-26); no database yet = no replies. Loaded on first use so
  // the reply modules stay out of the first-load bundle (UI-92).
  provide("reply-intents", {
    since: async (ws, fromIso) => (appDb ? (await import("../replies/read")).createReplyIntentReader(appDb).since(ws, fromIso) : []),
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
  // BP-11 (GC-D6, GC-D1): the real suppress(); no writable database yet = refused loudly, never dropped.
  // BP-13/BP-23 (DB-101, D218): every suppression is also added to the add-only Drive keep file, so
  // one made after the newest backup is merged back by the post-restore catch-up.
  provide("suppression-write", {
    suppress: async (ws, target, reason) => {
      const db = writableDb();
      if (!db) throw new NotBuiltError("suppression-write");
      await (await suppressorMod()).createSuppressor(db, { drive: appDrive() }).suppress(ws, target, reason);
    },
  });
  // BP-13 (DB-101): the post-restore hold; loaded on first use (UI-92). A catch-up without Drive
  // cannot merge the suppression file, so the hold stays (fail closed).
  const hold = async () => (await import("@/lib/suppression/restore-hold")).restoreHold(appDrive());
  provide("restore-hold", {
    onRestored: async (db, o) => (await hold()).onRestored(db, o),
    active: async (db) => (await hold()).active(db),
    catchUp: async (db, ws, o) => (await hold()).catchUp(db, ws, o),
  });
  // BP-16: the meetings captured from booking emails; no database yet = no meetings.
  provide("meetings-read", {
    between: async (ws, from, to) => (appDb ? (await meetingsMod()).createMeetingsReader(appDb).between(ws, from, to) : []),
    forAccount: async (ws, accountId) => (appDb ? (await meetingsMod()).createMeetingsReader(appDb).forAccount(ws, accountId) : []),
  });
  // BP-17: the deals created when an outcome is confirmed as qualified; no database yet = no deals.
  provide("deals-read", {
    open: async (ws) => (appDb ? (await dealsMod()).createDealsReader(appDb).open(ws) : []),
    forAccount: async (ws, accountId) => (appDb ? (await dealsMod()).createDealsReader(appDb).forAccount(ws, accountId) : []),
  });
  // BP-12a (GC-A7, CC-20): the one send gate; no writable database or no gate deps = held, 0 room.
  const gateDeps = async () => (sendGateDeps ? await sendGateDeps() : null);
  // The gate module loads on first use (UI-92: the home route's first-load JS stays within budget).
  let gate: SendGate | null = null;
  const sendGate = async (): Promise<SendGate> => (gate ??= (await import("../send/gate")).createSendGateProvider({ db: writableDb, deps: gateDeps }));
  provide("send-gate", {
    canSend: async (ws, item) => (await sendGate()).canSend(ws, item),
    capLeftToday: async (ws, mailboxId) => (await sendGate()).capLeftToday(ws, mailboxId),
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
