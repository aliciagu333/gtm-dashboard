/**
 * Start the shared database worker (issue 128) on its own, without the migration code: the
 * worker's PGlite load and IndexedDB read are the longest step of opening, so the page starts them
 * first and loads the rest of the storage code meanwhile (UI-92, D219). Client-only.
 */
import { LeaderChangedError, PGliteWorker } from "@electric-sql/pglite/worker";
import { forceBufferedWasm } from "./buffered-wasm";
import { endOnLeaderChange } from "./leader-change";
import { joinDatabase, restoreWasCut } from "./db-alone";

export function dbDataDir(e2e: boolean): string {
  return e2e ? "idb://gtm-dashboard-e2e" : "idb://gtm-dashboard";
}

export async function startDbWorker(e2e: boolean): Promise<PGliteWorker> {
  forceBufferedWasm();
  await joinDatabase();
  if (restoreWasCut()) await (await import("./restore-cut")).finishCutRestore(dbDataDir(e2e).slice("idb://".length));
  const dataDir = dbDataDir(e2e);
  // One worker per tab; PGlite elects one tab's worker to own the database and routes every
  // tab's queries to it, so tabs never hold separate copies (issue 128, DB-107).
  const worker = new Worker("/db/worker.js", { type: "module" });
  return endOnLeaderChange(await PGliteWorker.create(worker, { dataDir, id: dataDir }), () => new LeaderChangedError());
}
