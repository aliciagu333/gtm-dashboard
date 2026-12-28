// D273/D275 acceptance (Tier 1: opt-outs, restore). A restore on a browser with its own secret for
// hashing (a new one) must still honour every opt-out and erasure kept in Drive (DB-101).
import { afterEach, describe, expect, it } from "vitest";
import { openMemoryDb, snapshot, reopen, type Db } from "../support/db";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { namedDrive } from "../support/data-rights";
import { createSuppressor } from "@/lib/suppression/suppress";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { applyKeepOnOpen, keepOptOuts, openKeepStore, readPepper } from "@/lib/rights/keep-store";
import { applyCarried, carriedOptOuts } from "@/lib/rights/carry-opt-outs";
import { addAccount, seedWorkspace } from "../support/accounts";

const dbs: Db[] = [];
const fresh = async () => {
  const d = await openMemoryDb();
  dbs.push(d);
  return d;
};
const again = async (s: Parameters<typeof reopen>[0]) => {
  const d = await reopen(s);
  dbs.push(d);
  return d;
};
afterEach(async () => {
  while (dbs.length) await dbs.pop()!.close().catch(() => undefined);
});
const wsOf = async (db: Db) => (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
const suppressed = async (db: Db, email: string) => createSuppressionChecker(db).isSuppressed(await wsOf(db), { email });

describe("opt-outs after a restore on a new browser (D273, DB-101)", () => {
  for (const older of [true, false]) {
    // @spec: docs/spec/BUG_PREVENTION.md "Restore from backup loses opt-outs made after the backup"
    it(`a new browser's empty database never hides the opt-outs in Drive (${older ? "the backup has an older opt-out" : "the backup has none"})`, async () => {
      const first = await fresh();
      const drive = namedDrive();
      const ws = await wsOf(first);
      if (older) await createSuppressor(first, { drive: drive.transport }).suppress(ws, { email: "old@before.example.com" }, "unsubscribe_link");
      const backup = await snapshot(first);
      await createSuppressor(first, { drive: drive.transport }).suppress(ws, { email: "new@after.example.com" }, "unsubscribe_link");
      const pepper = await readPepper(first);

      const newBrowser = await fresh();
      const keep = memoryBackend();
      await keepOptOuts(newBrowser, keep);
      const restored = await again(backup);
      await applyKeepOnOpen(restored, { keep, drive: drive.transport });
      expect(await suppressed(restored, "new@after.example.com")).toBe(true);
      expect(await readPepper(restored)).toBe(pepper);
    });
  }

  // @spec: docs/spec/BUG_PREVENTION.md "Restore from backup loses opt-outs made after the backup"
  it("opt-outs kept on this device under another secret do not hide the ones in Drive", async () => {
    const first = await fresh();
    const drive = namedDrive();
    const backup = await snapshot(first);
    await createSuppressor(first, { drive: drive.transport }).suppress(await wsOf(first), { email: "new@after.example.com" }, "unsubscribe_link");
    const other = await fresh();
    await createSuppressor(other, {}).suppress(await wsOf(other), { email: "x@other.example.com" }, "dnc_manual");
    const keep = memoryBackend();
    await keepOptOuts(other, keep);
    expect((await openKeepStore(keep).read()).suppression.length).toBeGreaterThan(0);
    const restored = await again(backup);
    await applyKeepOnOpen(restored, { keep, drive: drive.transport });
    expect(await suppressed(restored, "new@after.example.com")).toBe(true);
  });

  // @spec: docs/spec/BUG_PREVENTION.md "Restore from backup loses opt-outs made after the backup"
  it("opt-outs from two histories live side by side, on this device and in Drive, and each still counts", async () => {
    const drive = namedDrive();
    const keep = memoryBackend();
    const one = await fresh();
    const two = await fresh();
    const oneEmpty = await snapshot(one);
    const twoEmpty = await snapshot(two);
    await createSuppressor(one, { drive: drive.transport }).suppress(await wsOf(one), { email: "a@one.example.com" }, "dnc_manual");
    await keepOptOuts(one, keep);
    await createSuppressor(two, { drive: drive.transport }).suppress(await wsOf(two), { email: "b@two.example.com" }, "dnc_manual");
    await keepOptOuts(two, keep);
    for (const [snap, email] of [[oneEmpty, "a@one.example.com"], [twoEmpty, "b@two.example.com"]] as const) {
      const fromDevice = await again(snap);
      await applyKeepOnOpen(fromDevice, { keep, drive: null });
      expect(await suppressed(fromDevice, email)).toBe(true);
      const fromDrive = await again(snap);
      await applyKeepOnOpen(fromDrive, { keep: memoryBackend(), drive: drive.transport });
      expect(await suppressed(fromDrive, email)).toBe(true);
    }
  });

  // @spec: docs/spec/BUG_PREVENTION.md "Restore from backup loses opt-outs made after the backup"
  it("an opt-out made here before restoring another history is carried over", async () => {
    const here = await fresh();
    const ctx = await seedWorkspace(here, "pre_seed");
    const ws = ctx.ws;
    const account = await addAccount(here, ctx, { name: "Carry", domain: "carry.example.com" });
    await here.query("insert into people (workspace_id, account_id, name, email) values ($1, $2, 'Dana', 'dana@carry.example.com')", [ws, account]);
    await createSuppressor(here, {}).suppress(ws, { email: "dana@carry.example.com" }, "dnc_manual");
    const carried = await carriedOptOuts(here);
    const restored = await fresh();
    expect(await suppressed(restored, "dana@carry.example.com")).toBe(false);
    await applyCarried(restored, carried);
    expect(await suppressed(restored, "dana@carry.example.com")).toBe(true);
  });
});
