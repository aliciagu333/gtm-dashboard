/**
 * Browser database bootstrap (client-only). Connects to the one IndexedDB-backed PGlite instance shared by all tabs (a worker, issue 128) — under
 * Playwright in its own database name (each test's fresh browser context isolates it, and it
 * survives a reload or a move to another page within the test, as a founder's data does;
 * BP-04b, D352) — runs the
 * migrations, and exposes the test-restore used by the backup verifier. Only ever called from
 * a useEffect, never during server prerender (PGlite needs the browser).
 */
import { PgliteClient } from "@/lib/db/client";
import { openDatabase, type Db } from "@/lib/db/open";
import type { MigrateOptions } from "@/lib/db/migrate";
import { createSafetyCopies } from "@/lib/db/safety-copy";
import { idbSafetyStore } from "@/lib/db/safety-copy-idb";
import { nowMs } from "@/lib/clock";
import { forceBufferedWasm } from "./buffered-wasm";
import type { PGliteWorker } from "@electric-sql/pglite/worker";

/**
 * PGlite's worker client makes three extra round trips to the database worker around every
 * query to hand a Blob in or out (COPY ... FROM/TO '/dev/blob'). The app never does that, so a
 * query's blob steps are no-ops here, and a caller that passes a blob fails loudly instead of
 * being silently ignored. About a sixth of the messages per query (issue 128, UI-92).
 */
function skipBlobRoundTrips(pg: object): void {
  const lite = pg as { _handleBlob: (blob?: unknown) => Promise<void>; _cleanupBlob: () => Promise<void>; _getWrittenBlob: () => Promise<undefined> };
  lite._handleBlob = async (blob) => {
    if (blob) throw new Error("blob transfer is not supported by the shared database worker");
  };
  lite._cleanupBlob = async () => {};
  lite._getWrittenBlob = async () => undefined;
}

export async function initBrowserDb(opts: { e2e: boolean; migrateOptions?: MigrateOptions; started?: Promise<PGliteWorker> }): Promise<Db> {
  // `started`: the worker the page already began opening (startDbWorker, UI-92, D219).
  const pg = await (opts.started ?? (await import("./db-worker-start")).startDbWorker(opts.e2e));
  skipBlobRoundTrips(pg);
  const client = new PgliteClient(pg);
  // D274: a copy of the founder's data before an update changes how it is stored.
  const beforeMigrate = createSafetyCopies(idbSafetyStore(), { nowMs }).beforeUpgrade(client);
  // One tab at a time: two tabs opened together on a new browser both tried to set it up, and one
  // of them failed to open (D276).
  const open = () => openDatabase(client, { beforeMigrate, ...opts.migrateOptions });
  return navigator.locks ? navigator.locks.request("gtm-open", open) : open();
}

/**
 * BP-24 (D571): the sample company's own database, separate from the founder's real one. It is
 * marked as sample, so the action wrapper refuses approve and send on it and backups, exports
 * and the real providers refuse to take it; it is filled with the demo company on first open.
 */
export async function initSampleDb(opts: { e2e: boolean }): Promise<Db> {
  forceBufferedWasm();
  const [{ PGlite }, { sampleDbName }, { markSampleDb }, { seedSampleCompany }] = await Promise.all([
    import("@electric-sql/pglite"),
    import("@/lib/sample/browser"),
    import("@/lib/sample/guard"),
    import("@/lib/sample/workspace"),
  ]);
  const pg = await PGlite.create(`idb://${sampleDbName(opts.e2e)}`);
  const client = new PgliteClient(pg);
  markSampleDb(client);
  const db = await openDatabase(client, {});
  markSampleDb(db);
  await seedSampleCompany(db);
  return db;
}

const COUNTED = ["workspaces", "memberships", "settings_local", "audit_log", "diagnostics", "backups", "devices"];

/** Restore a dump into a throwaway database and count its rows (the DB-111 test-restore). */
export async function restoreAndCount(bytes: Uint8Array): Promise<Record<string, number>> {
  forceBufferedWasm();
  const client = await PgliteClient.loadFromDump(new Blob([bytes as unknown as BlobPart]));
  try {
    const counts: Record<string, number> = {};
    for (const t of COUNTED) {
      const r = await client.query<{ n: number }>(`select count(*)::int as n from ${t}`);
      counts[t] = Number(r.rows[0].n);
    }
    return counts;
  } finally {
    await client.close();
  }
}
