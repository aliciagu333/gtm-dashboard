/**
 * Browser database bootstrap (client-only). Creates an IndexedDB-backed PGlite instance — under
 * Playwright in its own database name (each test's fresh browser context isolates it, and it
 * survives a reload or a move to another page within the test, as a founder's data does;
 * BP-04b, D352) — runs the
 * migrations, and exposes the test-restore used by the backup verifier. Only ever called from
 * a useEffect, never during server prerender (PGlite needs the browser).
 */
import { PgliteClient, type TabChannel } from "@/lib/db/client";
import { openDatabase, type Db } from "@/lib/db/open";
import type { MigrateOptions } from "@/lib/db/migrate";

/**
 * Force non-streaming WebAssembly compilation. A plain static file server (and the e2e
 * serve-out) may send PGlite's `.wasm` with a non-`application/wasm` content type, which makes
 * `WebAssembly.{compile,instantiate}Streaming` reject. Reading the ArrayBuffer first ignores
 * the content type and compiles the same bytes. Harmless everywhere; installed before PGlite
 * loads its wasm. (Production hosts already set the right type; this just removes the dependency.)
 */
function forceBufferedWasm(): void {
  const WA = globalThis.WebAssembly as unknown as {
    __gtmBuffered?: boolean;
    instantiate: (b: BufferSource, i?: object) => Promise<WebAssembly.WebAssemblyInstantiatedSource>;
    compile: (b: BufferSource) => Promise<WebAssembly.Module>;
    instantiateStreaming?: (src: Response | Promise<Response>, i?: object) => Promise<WebAssembly.WebAssemblyInstantiatedSource>;
    compileStreaming?: (src: Response | Promise<Response>) => Promise<WebAssembly.Module>;
  };
  if (!WA || WA.__gtmBuffered) return;
  WA.__gtmBuffered = true;
  WA.instantiateStreaming = async (src, imports) => {
    const resp = await src;
    return WA.instantiate(await resp.arrayBuffer(), imports);
  };
  WA.compileStreaming = async (src) => {
    const resp = await src;
    return WA.compile(await resp.arrayBuffer());
  };
}

export async function initBrowserDb(opts: { e2e: boolean; migrateOptions?: MigrateOptions }): Promise<Db> {
  forceBufferedWasm();
  const { PGlite } = await import("@electric-sql/pglite");
  const dataDir = opts.e2e ? "idb://gtm-dashboard-e2e" : "idb://gtm-dashboard";
  const client = new PgliteClient(await PGlite.create(dataDir));
  // Another tab's write makes this tab's copy old: reopen before the next query (D498).
  if (typeof BroadcastChannel !== "undefined") {
    client.watchOtherTabs(new BroadcastChannel(`gtm-db:${dataDir}`) as unknown as TabChannel, () => PGlite.create(dataDir));
  }
  return openDatabase(client, opts.migrateOptions ?? {});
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
