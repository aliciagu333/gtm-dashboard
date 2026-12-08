// Contracts wave CT-W (D203): where each home prompt registers its real module, one line per
// provider inside registerRealProviders(), e.g. `provide("approvals-read", createApprovalsReader());`
// (BP-09, importing `provide` from "./providers"). The app shell calls registerRealProviders()
// once at start (src/components/GtmApp.tsx). Empty until the first home prompt merges;
// lines appended by two branches merge trivially. tests/unit/contracts/providers.test.ts checks
// that every provider whose home prompt is logged passing is registered here.

import type { PgClient } from "../db/client";
import { provide, NotBuiltError } from "./providers";
import type { Db } from "../db/open";
import { createSuppressionChecker } from "../suppression/check";
import { createSuppressor } from "../suppression/suppress";
import { createSendGateProvider, type GateDeps } from "../send/gate";

let registeredOnce = false;
let appDb: Pick<PgClient, "query"> | null = null;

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
export function setRealProvidersDb(db: Db | Pick<PgClient, "query"> | null): void {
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
  // BP-11 (GC-D6, GC-D1): the real suppress(); no writable database yet = refused loudly, never dropped.
  provide("suppression-write", {
    suppress: async (ws, target, reason) => {
      const db = writableDb();
      if (!db) throw new NotBuiltError("suppression-write");
      await createSuppressor(db).suppress(ws, target, reason);
    },
  });
  // BP-12a (GC-A7, CC-20): the one send gate; no writable database or no gate deps = held, 0 room.
  const gateDeps = async () => (sendGateDeps ? await sendGateDeps() : null);
  provide("send-gate", createSendGateProvider({ db: writableDb, deps: gateDeps }));
}
