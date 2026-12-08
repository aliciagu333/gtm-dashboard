// DB-101 re-test at BP-23: the unified open path (applyKeepOnOpen) also merges BP-13's add-only
// Drive suppression file, so a restore from a backup older than three opt-outs still suppresses
// all three, on this device and on a new one.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, snapshot, reopen, type Db } from "../support/db";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { namedDrive } from "../support/data-rights";
import { createSuppressor } from "@/lib/suppression/suppress";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { applyKeepOnOpen } from "@/lib/rights/keep-store";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const OUT = ["a.one@later.example.com", "b.two@later.example.com", "c.three@later.example.com"];

describe("DB-101 (BP-23) opt-outs after a backup survive the restore", () => {
  it("three unsubscribes after T0 are suppressed again after restoring the T0 backup", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-101 "Given a backup at T0 and 3 unsubscribes after T0, When restored and replayed, Then all 3 are suppressed"
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const t0 = await snapshot(db);
    const drive = namedDrive();
    for (const e of OUT) await createSuppressor(db, { drive: drive.transport }).suppress(ws, { email: e }, "unsubscribe_link");
    await db.close();
    db = await reopen(t0);
    for (const e of OUT) expect(await createSuppressionChecker(db).isSuppressed(ws, { email: e })).toBe(false);
    await applyKeepOnOpen(db, { keep: memoryBackend(), drive: drive.transport });
    for (const e of OUT) expect(await createSuppressionChecker(db).isSuppressed(ws, { email: e }), e).toBe(true);
  });
});
