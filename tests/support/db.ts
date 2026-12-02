// Shared test helper for BP-01a database tests. Works under both vitest (tests/bugs,
// tests/acceptance) and `node --test` via tsx (tests/db). Imports src by RELATIVE path
// so tsx (which does not resolve the `@/` tsconfig alias) can load it too.
import { PGlite } from "@electric-sql/pglite";
import { PgliteClient } from "../../src/lib/db/client";
import { openDatabase, Db } from "../../src/lib/db/open";
import type { StorageEnv } from "../../src/lib/storage/health";

/** A fresh in-memory PGlite database with migrations applied and the v1 workspace seeded. */
export async function openMemoryDb(opts?: {
  beforeMigrate?: (version: number) => void | Promise<void>;
}): Promise<Db> {
  const client = new PgliteClient(await PGlite.create());
  return openDatabase(client, opts);
}

/** A raw PgliteClient (no migrations) for runner-level tests. */
export async function rawClient(): Promise<PgliteClient> {
  return new PgliteClient(await PGlite.create());
}

/** Dump a database's bytes (models closing the tab / a backup export). */
export async function snapshot(db: Db): Promise<Blob | File> {
  return (db.raw as PgliteClient).dump();
}

/** Reopen a dumped database (models a page reload / new device from a backup). */
export async function reopen(dump: Blob | File): Promise<Db> {
  return openDatabase(await PgliteClient.loadFromDump(dump));
}

/** A configurable fake of navigator.storage for storage-health tests. */
export function fakeStorageEnv(cfg: {
  persist?: boolean;
  persisted?: boolean;
  usage?: number;
  quota?: number;
}): StorageEnv {
  return {
    persist: async () => cfg.persist ?? false,
    persisted: async () => cfg.persisted ?? false,
    estimate: async () => ({ usage: cfg.usage ?? 0, quota: cfg.quota ?? 0 }),
  };
}
