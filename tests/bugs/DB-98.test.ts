// DB-98: a restore must never resurrect an erased person. erasure_log is kept outside the
// restorable database (device keep store + add-only Drive file, D560) and replayed after every
// restore and on every open, before anyone can read people.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, snapshot, reopen, type Db } from "../support/db";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { DAY, T0, ERASE, FRESH, namedDrive, scanForPerson, seedPersonEverywhere } from "../support/data-rights";
import { logDsr, completeDsr } from "@/lib/rights/dsr";
import { applyKeepOnOpen } from "@/lib/rights/keep-store";
import { openWorkspace } from "@/lib/rights/open";
import { createSuppressionChecker } from "@/lib/suppression/check";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function erasedWithOldBackup() {
  db = await openMemoryDb();
  const p = await seedPersonEverywhere(db);
  const old = await snapshot(db);
  const drive = namedDrive();
  const keep = memoryBackend();
  const ctx = { role: "owner" as const, ws: p.ws, actorId: null };
  const logged = await logDsr(db, ctx, { personId: p.personId, type: "delete", idempotencyId: "db98-log", nowMs: T0 });
  const requestId = (logged.ok && logged.data ? logged.data.id : "") as string;
  const backup = { takeAndVerify: async () => ({ verified: true, fileId: drive.put("backup-fresh.gtmb", "fresh") }) };
  await completeDsr(db, ctx, { requestId, signIn: FRESH, drive: drive.transport, keep, backup, idempotencyId: "db98-run", nowMs: T0 + DAY });
  await db.close();
  db = null;
  return { p, old, drive, keep };
}

describe("DB-98 the erasure log is replayed after every restore", () => {
  it("a restore of a backup older than an erasure: the person is erased again and suppressed", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-98 "Given a restore of a backup older than an erasure, When the replay runs, Then the person is erased again, suppressed, and no screen shows them first."
    const e = await erasedWithOldBackup();
    db = await reopen(e.old);
    const r = await applyKeepOnOpen(db, { keep: e.keep, drive: e.drive.transport });
    expect(r.replayed).toBeGreaterThanOrEqual(1);
    expect(await scanForPerson(db)).toEqual([]);
    expect(await createSuppressionChecker(db).isSuppressed(e.p.ws, { email: ERASE.email })).toBe(true);
  });

  it("no screen reads people before the replay: the app's open path runs it first", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-98 "After every restore and on every open, replay it before anyone can use the data."
    const e = await erasedWithOldBackup();
    const reads: string[] = [];
    const opened = await openWorkspace({
      open: async () => reopen(e.old),
      keep: e.keep,
      drive: e.drive.transport,
      onReady: async (d: Db) => {
        reads.push(...(await scanForPerson(d)));
      },
    });
    db = opened.db;
    expect(reads).toEqual([]);
  });
});
