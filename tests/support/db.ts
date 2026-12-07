// Shared test helper for BP-01a database tests. Works under both vitest (tests/bugs,
// tests/acceptance) and `node --test` via tsx (tests/db). Imports src by RELATIVE path
// so tsx (which does not resolve the `@/` tsconfig alias) can load it too.
//
// PGlite's first create() in a process pays a one-time WASM compile + initdb (seconds). The
// vitest `bugs` rung runs ~57 files, each in its own worker; a burst of parallel compiles
// saturates the CPU and makes even unrelated tests (e.g. ones that spawn eslint) time out.
// Two measures keep every test well under vitest's 5s per-test timeout:
//   1. Each worker keeps ONE PGlite instance, created at import (not counted against any
//      test's timeout); openMemoryDb()/rawClient() reset its schema instead of creating a
//      new database. Only reopen() (a modelled reload) makes a second instance.
//   2. A machine-wide lock serialises the expensive create() calls, so the compiles happen
//      one at a time instead of all at once — no CPU storm, no starved neighbours.
import { mkdirSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { PgliteClient } from "../../src/lib/db/client";
import { openDatabase, Db } from "../../src/lib/db/open";

// Re-exported so tests can `import { openMemoryDb, type Db } from "../support/db"`.
export type { Db } from "../../src/lib/db/open";
import { nowMs } from "../../src/lib/clock";
import type { StorageEnv } from "../../src/lib/storage/health";

const CREATE_LOCK = path.join(os.tmpdir(), "gtm-pglite-create.lock");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Serialise PGlite.create() across all workers so only one WASM compile runs at a time. */
async function lockedCreate<T>(make: () => Promise<T>): Promise<T> {
  for (;;) {
    try {
      mkdirSync(CREATE_LOCK);
      break;
    } catch {
      try {
        if (nowMs() - statSync(CREATE_LOCK).mtimeMs > 90_000) {
          rmSync(CREATE_LOCK, { recursive: true, force: true }); // steal a crashed worker's lock
          continue;
        }
      } catch {
        continue; // lock vanished between calls; retry immediately
      }
      await sleep(40);
    }
  }
  try {
    return await make();
  } finally {
    rmSync(CREATE_LOCK, { recursive: true, force: true });
  }
}

/** A PgliteClient over a shared instance: close() is a no-op so the instance is reused. */
class SharedPgliteClient extends PgliteClient {
  override async close(): Promise<void> {
    /* the shared instance outlives individual tests */
  }
}

let sharedPg: PGlite | null = null;
async function sharedInstance(): Promise<PGlite> {
  if (!sharedPg) sharedPg = await lockedCreate(() => PGlite.create());
  await sharedPg.exec("drop schema if exists public cascade; create schema public;");
  return sharedPg;
}

// Pre-create the shared instance at import time, before any test's timeout can start.
sharedPg = await lockedCreate(() => PGlite.create());

/** A fresh in-memory database with migrations applied and the v1 workspace seeded. */
export async function openMemoryDb(opts?: {
  beforeMigrate?: (version: number) => void | Promise<void>;
}): Promise<Db> {
  const pg = await sharedInstance();
  return openDatabase(new SharedPgliteClient(pg), opts);
}

/**
 * BP-05a (D360): the database refuses a research job until the current stage's step 0 is done.
 * Tests of the job queue and the spend gate that use "research" as their job kind call this
 * first: it gives the seeded workspace a stage (seed, if none) and a completed step 0.
 * Raw state setup only.
 */
export async function allowResearchJobs(db: Db, ws: string): Promise<void> {
  await db.raw.query("update workspaces set current_stage = coalesce(current_stage, 'seed') where id = $1", [ws]);
  await db.raw.query(
    `insert into step0_inputs (workspace_id, stage, completed_at)
     select id, current_stage, now() from workspaces where id = $1
     on conflict (workspace_id, stage) do update set completed_at = coalesce(step0_inputs.completed_at, now())`,
    [ws],
  );
}

/** A raw client on a clean (unmigrated) schema for runner-level tests. */
export async function rawClient(): Promise<PgliteClient> {
  const pg = await sharedInstance();
  return new SharedPgliteClient(pg);
}

/** Dump a database's bytes (models closing the tab / a backup export). */
export async function snapshot(db: Db): Promise<Blob | File> {
  return (db.raw as PgliteClient).dump();
}

/** Reopen a dumped database (models a page reload / new device from a backup). */
export async function reopen(dump: Blob | File): Promise<Db> {
  const client = await lockedCreate(() => PgliteClient.loadFromDump(dump));
  return openDatabase(client);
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
