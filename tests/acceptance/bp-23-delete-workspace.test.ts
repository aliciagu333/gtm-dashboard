// BP-23 tests-first (tests-ahead draft): workspace deletion (F-S9-05, D561, D562) and the keep
// store (D560, D561). Deletion lists Drive first (unreachable: nothing is touched), writes a
// `deleting` marker and the pepper into the keep store, closes a second tab's data, deletes every
// Drive backup version and the sending lock file, then the on-device database last (the local
// run log lives in it), and signs out. Only the suppression record (hashed address, reason, date),
// the erasure log and the pepper survive, in the device keep store and Drive's add-only files; a
// later sign-up merges them back, so an opt-out is never lost.
//
// Module API these tests fix for the builder:
//   @/lib/rights/keep-store
//     KEEP_FILE_NAMES: readonly string[]   (BP-13's Drive suppression file and its sibling erasure file)
//     openKeepStore(backend: KvBackend) -> { read(): Promise<{ suppression: { emailHash, reason, at }[],
//                                            erasures: { hash, requestedAt, completedAt }[], pepper: string | null,
//                                            deleting: { startedAtMs } | null }> }
//     applyKeepOnOpen(db, { keep: KvBackend, drive: DriveTransport | null }) -> { merged, replayed }
//       (merges both stores into the database and replays the erasure log before any screen reads people)
//   @/lib/rights/delete-workspace
//     deleteWorkspace(deps) / resumeDeletion(deps), deps = { db, ws, typedName, signIn, drive: DriveTransport,
//       keep: KvBackend, closeOtherTabs(), dropDatabase(), signOut() }
//       -> { ok: true } | { ok: false, code: "needs_sign_in" | "name_mismatch" | "drive_unreachable" | "not_finished", message }
//   @/lib/suppression/suppress createSuppressor(db, { drive }) (BP-11, BP-13), @/lib/suppression/check
//   createSuppressionChecker(db) (BP-05a), @/lib/suppression/hash emailHash(db, email) (BP-05a)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { ERASE, FRESH, STALE, count, namedDrive, seedPersonEverywhere, type NamedDrive } from "../support/data-rights";
import { KEEP_FILE_NAMES, openKeepStore, applyKeepOnOpen } from "@/lib/rights/keep-store";
import { deleteWorkspace, resumeDeletion } from "@/lib/rights/delete-workspace";
import { createSuppressor } from "@/lib/suppression/suppress";
import { createSuppressionChecker } from "@/lib/suppression/check";
import { emailHash } from "@/lib/suppression/hash";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const OPTED_OUT = "former.lead@quillmere.example.com";

/** A workspace with data, an opt-out, three backup versions and the sending lock file in Drive. */
async function rig() {
  db = await openMemoryDb();
  const p = await seedPersonEverywhere(db);
  const name = (await db.query<{ name: string }>("select name from workspaces where id = $1", [p.ws])).rows[0].name;
  const drive = namedDrive();
  await createSuppressor(db, { drive: drive.transport }).suppress(p.ws, { email: OPTED_OUT }, "unsubscribe_link");
  for (const n of ["backup-2026-12-12.gtmb", "backup-2026-12-13.gtmb", "backup-2026-12-14.gtmb"]) drive.put(n, `encrypted dump mentioning ${ERASE.name}`);
  drive.put("sending-lock.json", JSON.stringify({ deviceId: "dev-1", at: "2026-12-14T16:00:00Z" }));
  const keep = memoryBackend();
  const calls: string[] = [];
  let dropped = false;
  const deps = (d: NamedDrive = drive, over: Record<string, unknown> = {}) => ({
    db: db!,
    ws: p.ws,
    typedName: name,
    signIn: FRESH,
    drive: d.transport,
    keep,
    closeOtherTabs: async () => void calls.push("closeOtherTabs"),
    dropDatabase: async () => {
      calls.push("dropDatabase");
      dropped = true;
    },
    signOut: async () => void calls.push("signOut"),
    ...over,
  });
  return { p, name, drive, keep, calls, deps, wasDropped: () => dropped };
}

describe("BP-23 workspace deletion (F-S9-05, D562)", () => {
  it("deletes every Drive backup version, the lock file and the database; only the keep files remain", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Given a workspace deletion Then the on-device database, every Drive backup version, the lock file and the run log are gone, and only suppression records remain (F-S9-05)"
    const r = await rig();
    const before = r.drive.calls.length;
    expect(await deleteWorkspace(r.deps())).toEqual({ ok: true });
    expect(r.drive.calls[before]).toBe("files.list"); // Drive is listed before anything is touched
    expect(r.drive.names().every((n) => KEEP_FILE_NAMES.includes(n))).toBe(true);
    expect(r.drive.names().length).toBeGreaterThan(0);
    for (const n of r.drive.names()) {
      const t = r.drive.text(n)!;
      for (const needle of [ERASE.name, ERASE.email, ERASE.marker, OPTED_OUT]) expect(t, `${n} holds ${needle}`).not.toContain(needle);
    }
    // the database goes last, after the second tab closed its data; then sign-out
    expect(r.calls).toEqual(["closeOtherTabs", "dropDatabase", "signOut"]);
    const kept = await openKeepStore(r.keep).read();
    expect(kept.deleting).toBeNull();
    expect(kept.pepper).toBeTruthy();
    expect(kept.suppression.map((x) => x.reason)).toEqual(["unsubscribe_link"]);
    expect(kept.suppression[0].emailHash).not.toContain("@");
    expect(JSON.stringify(kept)).not.toContain(OPTED_OUT);
    db = null; // dropped
  });

  it("Drive unreachable: nothing is deleted and a retry is offered", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "first lists Drive (unreachable: nothing is touched)"
    const r = await rig();
    const names = r.drive.names();
    r.drive.failWith = { code: 503 };
    const res = await deleteWorkspace(r.deps());
    expect(res).toMatchObject({ ok: false, code: "drive_unreachable" });
    r.drive.failWith = null;
    expect(r.drive.names()).toEqual(names);
    expect(r.calls).toEqual([]);
    expect(r.wasDropped()).toBe(false);
    expect(await count(db!, "select 1 from people where id = $1", [r.p.personId])).toBe(1);
    expect((await openKeepStore(r.keep).read()).deleting).toBeNull();
  });

  it("a deletion that fails halfway leaves the marker; the next open finishes it", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Given a deletion that fails halfway Then the next open finishes it (D562)"
    const r = await rig();
    r.drive.failAfter = 3; // list + one delete succeed, then Drive errors
    const res = await deleteWorkspace(r.deps());
    expect(res).toMatchObject({ ok: false, code: "not_finished" });
    expect(res.ok === false && res.message).toMatch(/Not finished/);
    expect((await openKeepStore(r.keep).read()).deleting).not.toBeNull();
    expect(r.wasDropped()).toBe(false);
    r.drive.failAfter = null;
    expect(await resumeDeletion(r.deps())).toEqual({ ok: true });
    expect(r.drive.names().every((n) => KEEP_FILE_NAMES.includes(n))).toBe(true);
    expect(r.wasDropped()).toBe(true);
    expect((await openKeepStore(r.keep).read()).deleting).toBeNull();
    db = null;
  });

  it("needs the typed workspace name and a recent Google sign-in; otherwise nothing happens", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Types the workspace name, clicks Google sign-in and confirms"
    const r = await rig();
    const names = r.drive.names();
    expect(await deleteWorkspace(r.deps(r.drive, { typedName: `${r.name} ` + "x" }))).toMatchObject({ ok: false, code: "name_mismatch" });
    expect(await deleteWorkspace(r.deps(r.drive, { signIn: STALE }))).toMatchObject({ ok: false, code: "needs_sign_in" });
    expect(r.drive.names()).toEqual(names);
    expect(r.calls).toEqual([]);
    expect((await openKeepStore(r.keep).read()).deleting).toBeNull();
  });
});

describe("BP-23 the keep store survives deletion (D561)", () => {
  it("a new sign-up after deletion still suppresses the opted-out person: the kept pepper reproduces the hash", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "Given a workspace deleted and a new one signed up with the same Google account Then a person who had opted out is still suppressed, because the kept pepper reproduces the hash (D561)"
    const r = await rig();
    const oldHash = await emailHash(db!, OPTED_OUT);
    expect(await deleteWorkspace(r.deps())).toEqual({ ok: true });
    await db!.close();
    // same device: the keep store
    db = await openMemoryDb();
    await applyKeepOnOpen(db, { keep: r.keep, drive: null });
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    expect(await emailHash(db, OPTED_OUT)).toBe(oldHash);
    expect(await createSuppressionChecker(db).isSuppressed(ws, { email: OPTED_OUT })).toBe(true);
    await db.close();
    // another device: an empty keep store, the Drive files only
    db = await openMemoryDb();
    await applyKeepOnOpen(db, { keep: memoryBackend(), drive: r.drive.transport });
    const ws2 = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    expect(await createSuppressionChecker(db).isSuppressed(ws2, { email: OPTED_OUT })).toBe(true);
    expect(await createSuppressionChecker(db).isSuppressed(ws2, { email: "someone.new@quillmere.example.com" })).toBe(false);
  });

  it("the keep store is its own browser store: never part of a backup", async () => {
    // @spec: prompts/BP-23-notifications-data-rights.md "a small separate browser store (its own IndexedDB database, outside PGlite and never in a backup)"
    await rig();
    const tables = (await db!.query<{ t: string }>("select table_name as t from information_schema.tables where table_schema = 'public'")).rows.map((x) => x.t);
    expect(tables.filter((t) => t.search(/keep/i) >= 0)).toEqual([]);
  });
});
