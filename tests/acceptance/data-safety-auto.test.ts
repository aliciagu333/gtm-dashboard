// D273 acceptance (Tier 1: backup, restore, migrations, data rights). Everything the founder saves
// reaches their Google Drive without a button, comes back on a new or cleared browser, and has a
// copy on the device before an upgrade or a restore replaces it.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openMemoryDb, rawClient, type Db } from "../support/db";
import { memoryDrive, restoreAndCount } from "../support/backup";
import { BackupManager } from "../../src/lib/backup/manager";
import { DriveBackupStore } from "../../src/lib/backup/drive";
import { AUTO_BACKUP_DELAY_MS, AUTO_BACKUP_MAX_WAIT_MS, createAutoBackup } from "../../src/lib/backup/auto";
import { createSafetyCopies, type SafetyCopy, type SafetyStore } from "../../src/lib/db/safety-copy";
import { runMigrations } from "../../src/lib/db/migrate";
import { MIGRATIONS } from "../../src/lib/db/migrations";
import { hasFounderWork } from "../../src/lib/recovery/founder-work";
import { listVersions } from "../../src/lib/recovery/launch";
import { deleteDevice } from "../../src/lib/rights/delete-device";
import { openKeepStore } from "../../src/lib/rights/keep-store";
import { memoryBackend } from "../../src/lib/ai/keystore";
import { ackDataNotice } from "../../src/lib/setup/actions";
import { recordApproverChoice } from "../../src/lib/shared/team";
import { pickTraction } from "../../src/lib/stage/actions";
import { ownerCtx, wsOf } from "../support/later";
import type { GoogleToken } from "../../src/lib/auth/token";

const NOW = 1_700_000_000_000;
const token: GoogleToken = { accessToken: "ya29.X", scopes: [], email: "f@example.com", expiresAtMs: NOW + 86_400_000 };

let db: Db | null = null;
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await db?.close();
  db = null;
});

const change = (d: Db, name: string) =>
  d.writeOnce(`change:${name}`, async (tx) => {
    await tx.query("insert into settings_local(name, value) values ($1, '1'::jsonb)", [name]);
  });

describe("automatic backups (D273)", () => {
  beforeEach(() => vi.useFakeTimers());

  function rig(over: { ready?: () => boolean; unsaved?: () => boolean; results?: { ok: boolean; code?: string }[] } = {}) {
    let runs = 0;
    const results = over.results ?? [];
    const auto = createAutoBackup({
      ready: () => over.ready?.() ?? true,
      unsaved: async () => over.unsaved?.() ?? true,
      backup: async () => results[runs++] ?? { ok: true },
      lock: (fn) => fn(),
      done: () => undefined,
    });
    return { auto, runs: () => runs };
  }

  // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md "60 s after the last change, when the tab is hidden/closed (best effort), and on a \"Back up now\" button"
  it("runs once, 60 s after the last change", async () => {
    const r = rig();
    r.auto.changed();
    await vi.advanceTimersByTimeAsync(AUTO_BACKUP_DELAY_MS - 1);
    r.auto.changed();
    await vi.advanceTimersByTimeAsync(AUTO_BACKUP_DELAY_MS - 1);
    expect(r.runs()).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(r.runs()).toBe(1);
    expect(AUTO_BACKUP_DELAY_MS).toBe(60_000);
  });

  // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md "a backup goes to Drive within a minute and when the tab hides"
  it("a founder who never stops typing is still backed up", async () => {
    const r = rig();
    for (let t = 0; t < AUTO_BACKUP_MAX_WAIT_MS + 1_000; t += 10_000) {
      r.auto.changed();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(r.runs()).toBeGreaterThanOrEqual(1);
  });

  // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md "when the tab is hidden/closed (best effort)"
  it("runs at once when the tab is hidden, and only if something changed", async () => {
    let dirty = true;
    const r = rig({ unsaved: () => dirty });
    await r.auto.flush();
    expect(r.runs()).toBe(1);
    dirty = false;
    await r.auto.flush();
    expect(r.runs()).toBe(1);
  });

  // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md "60 s after the last change"
  it("waits while Google isn't connected, then runs as soon as it is", async () => {
    let on = false;
    const r = rig({ ready: () => on });
    r.auto.changed();
    await vi.advanceTimersByTimeAsync(10 * AUTO_BACKUP_DELAY_MS);
    expect(r.runs()).toBe(0);
    on = true;
    await r.auto.flush();
    expect(r.runs()).toBe(1);
  });

  // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md "a backup goes to Drive within a minute"
  it("a failed backup is tried again without a click; a full Drive is not hammered", async () => {
    const r = rig({ results: [{ ok: false, code: "offline" }, { ok: true }] });
    r.auto.changed();
    await vi.advanceTimersByTimeAsync(AUTO_BACKUP_DELAY_MS);
    expect(r.runs()).toBe(1);
    await vi.advanceTimersByTimeAsync(AUTO_BACKUP_MAX_WAIT_MS);
    expect(r.runs()).toBe(2);
    const full = rig({ results: Array.from({ length: 50 }, () => ({ ok: false, code: "quota_full" })) });
    full.auto.changed();
    await vi.advanceTimersByTimeAsync(60 * 60_000);
    expect(full.runs()).toBeLessThanOrEqual(13);
  });

  // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md "a backup goes to Drive within a minute"
  it("never runs two at once; a change during a backup gets its own", async () => {
    let finish: (() => void) | null = null;
    let active = 0;
    let most = 0;
    let runs = 0;
    const auto = createAutoBackup({
      ready: () => true,
      unsaved: async () => true,
      backup: async () => {
        runs++;
        most = Math.max(most, ++active);
        if (runs === 1) await new Promise<void>((res) => (finish = res));
        active--;
        return { ok: true };
      },
      lock: (fn) => fn(),
      done: () => undefined,
    });
    const first = auto.flush();
    await vi.advanceTimersByTimeAsync(0);
    auto.changed();
    void auto.flush();
    await vi.advanceTimersByTimeAsync(AUTO_BACKUP_DELAY_MS);
    expect(runs).toBe(1);
    finish!();
    await first;
    await vi.advanceTimersByTimeAsync(AUTO_BACKUP_DELAY_MS);
    expect(runs).toBe(2);
    expect(most).toBe(1);
  });

  // The page opening finished a cut-off backup, or another tab made it: the header kept saying "Not backed up".
  // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md "a backup goes to Drive within a minute"
  it("tells the header even when there was nothing left to back up", async () => {
    const told: boolean[] = [];
    const auto = createAutoBackup({ ready: () => true, unsaved: async () => false, backup: async () => ({ ok: false }), lock: (fn) => fn(), done: (o) => void told.push(o.ok) });
    await auto.flush();
    expect(told).toEqual([true]);
  });

  // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md "60 s after the last change"
  it("nothing runs after it is stopped", async () => {
    const r = rig();
    r.auto.changed();
    r.auto.stop();
    await vi.advanceTimersByTimeAsync(10 * AUTO_BACKUP_DELAY_MS);
    await r.auto.flush();
    expect(r.runs()).toBe(0);
  });
});

describe("a backup taken while the founder keeps working (D273)", () => {
  const store = (transport: ReturnType<typeof memoryDrive>["transport"]) => new DriveBackupStore({ transport, getToken: () => token, nowMs: () => NOW });

  // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md "each backup is test-restored before it counts"
  it("a change between the copy and the count does not fail the backup, and the change is not called backed up", async () => {
    db = await openMemoryDb();
    const raw = db.raw as unknown as { dump: () => Promise<Blob> };
    const dump = raw.dump.bind(raw);
    let writes = 0;
    raw.dump = async () => {
      const b = await dump();
      if (writes++ === 0) await change(db!, "typed-during-backup");
      return b;
    };
    try {
      const m = new BackupManager({ db, store: store(memoryDrive().transport), deviceId: "dev-A", nowMs: () => NOW, restoreAndCount });
      await change(db, "before");
      expect(await m.backupNow()).toMatchObject({ ok: true });
      expect((await m.chip()).state).toBe("backed_up");
      await change(db, "after");
      expect((await m.chip()).state).toBe("not_backed_up");
    } finally {
      raw.dump = dump;
    }
  });

  // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md "a backup goes to Drive within a minute"
  it("the file is compressed, so a backup each minute stays small in the founder's Drive, and it opens again", async () => {
    db = await openMemoryDb();
    await change(db, "kept");
    const drive = memoryDrive();
    const m = new BackupManager({ db, store: store(drive.transport), deviceId: "dev-A", nowMs: () => NOW, restoreAndCount });
    expect((await m.backupNow()).ok).toBe(true);
    const bytes = [...drive.files.values()][0];
    expect([bytes[0], bytes[1]]).toEqual([0x1f, 0x8b]);
    expect(bytes.length).toBeLessThan(15_000_000);
    expect((await restoreAndCount(bytes)).settings_local).toBe(1);
  });

  // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md "when the tab is hidden/closed (best effort), and on a \"Back up now\" button"
  it("Restore a version lists what is in Drive, newest first, even on a browser that made none of it", async () => {
    db = await openMemoryDb();
    const files: { id: string; name: string; appProperties?: Record<string, string>; bytes: Uint8Array }[] = [];
    const transport = (req: Record<string, unknown>) => {
      if (req.op === "files.create") {
        const f = { id: `f${files.length + 1}`, name: String(req.name), appProperties: req.appProperties as Record<string, string>, bytes: req.bytes as Uint8Array };
        files.push(f);
        return { id: f.id };
      }
      if (req.op === "files.get") return { data: files.find((f) => f.id === req.fileId)!.bytes };
      return { files: files.map(({ id, name, appProperties }) => ({ id, name, appProperties })) };
    };
    let now = NOW;
    const m = new BackupManager({ db, store: store(transport), deviceId: "dev-A", nowMs: () => now, restoreAndCount });
    await m.backupNow();
    await change(db, "more");
    now += 60_000;
    await m.backupNow();
    const v = await listVersions(store(transport));
    expect(v?.map((x) => x.createdAtMs)).toEqual([NOW + 60_000, NOW]);
    expect(await listVersions(new DriveBackupStore({ transport, getToken: () => null, nowMs: () => NOW }))).toBeNull();
  });
});

describe("a new browser takes the founder's data back (D273, DB-103, DB-110)", () => {
  // @spec: docs/spec/BUG_PREVENTION.md "DB-110"
  it("opening the app, the data notice and the approver question are not founder work; the first real answer is", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const ctx = ownerCtx(ws);
    expect(await hasFounderWork(db)).toBe(false);
    await db.writeOnce("system-on-open", (tx) => tx.query("select audit_append($1, 'system', null, 'learning.weekly', null, '{}'::jsonb)", [ws]));
    await recordApproverChoice(db, ctx, "me");
    await ackDataNotice(db, ctx);
    expect(await hasFounderWork(db)).toBe(false);
    await pickTraction(db, ctx, { traction: "no_customers", idempotencyId: "s1" });
    expect(await hasFounderWork(db)).toBe(true);
  });

  // @spec: docs/spec/BUG_PREVENTION.md "DB-110"
  it("a captured opt-out is work too, whoever wrote it", async () => {
    db = await openMemoryDb();
    await db.query("insert into suppression_global (domain_hash, reason) values (repeat('a', 64), 'reply_opt_out')");
    expect(await hasFounderWork(db)).toBe(true);
  });
});

function memorySafety(): SafetyStore & { items: SafetyCopy[]; full: boolean } {
  const s = {
    items: [] as SafetyCopy[],
    full: false,
    all: async () => s.items,
    put: async (c: SafetyCopy) => {
      if (s.full) throw new DOMException("full", "QuotaExceededError");
      s.items = [...s.items, c];
    },
    del: async (id: string) => {
      s.items = s.items.filter((c) => c.id !== id);
    },
  };
  return s;
}

describe("a copy on this device before older data is upgraded (D274, DB-109)", () => {
  const newest = Math.max(...MIGRATIONS.map((m) => m.version));
  const older = MIGRATIONS.filter((m) => m.version !== newest);

  // @spec: docs/spec/BUG_PREVENTION.md "DB-109"
  it("an existing database is copied once before its upgrade, the copy opens at the old version with the data, and the data survives the upgrade", async () => {
    const client = await rawClient();
    await runMigrations(client, older);
    await client.query("insert into workspaces (name) values ('Kept')");
    const store = memorySafety();
    const copies = createSafetyCopies(store, { nowMs: () => NOW });
    const r = await runMigrations(client, MIGRATIONS, { beforeMigrate: copies.beforeUpgrade(client) });
    expect(r.applied).toEqual([newest]);
    expect(store.items).toHaveLength(1);
    expect(store.items[0]).toMatchObject({ reason: "upgrade", schemaVersion: Math.max(...older.map((m) => m.version)), createdAtMs: NOW });
    const bytes = await copies.read(store.items[0].id);
    expect((await restoreAndCount(bytes!)).workspaces).toBe(1);
    expect((await client.query<{ name: string }>("select name from workspaces")).rows[0].name).toBe("Kept");
  });

  // @spec: docs/spec/BUG_PREVENTION.md "DB-109"
  it("a brand new database and an up-to-date one make no copy", async () => {
    const client = await rawClient();
    const store = memorySafety();
    const copies = createSafetyCopies(store, { nowMs: () => NOW });
    await runMigrations(client, MIGRATIONS, { beforeMigrate: copies.beforeUpgrade(client) });
    await runMigrations(client, MIGRATIONS, { beforeMigrate: copies.beforeUpgrade(client) });
    expect(store.items).toEqual([]);
  });

  // @spec: docs/spec/BUG_PREVENTION.md "DB-109"
  it("no room for the copy never locks the founder out of their data", async () => {
    const client = await rawClient();
    await runMigrations(client, older);
    const store = memorySafety();
    store.full = true;
    const r = await runMigrations(client, MIGRATIONS, { beforeMigrate: createSafetyCopies(store, { nowMs: () => NOW }).beforeUpgrade(client) });
    expect(r.failed).toBeUndefined();
    expect(r.applied).toHaveLength(1);
  });

  // @spec: docs/spec/BUG_PREVENTION.md "DB-109"
  it("keeps the last three copies for at most 30 days, and clears them all when asked (erasure, deletion)", async () => {
    db = await openMemoryDb();
    vi.spyOn(db.raw as unknown as { dump: () => Promise<Blob> }, "dump").mockResolvedValue(new Blob(["copy"]));
    const store = memorySafety();
    let now = NOW;
    const copies = createSafetyCopies(store, { nowMs: () => now });
    for (let i = 0; i < 5; i++) {
      now += 1_000;
      await copies.save(db.raw, "restore");
    }
    expect((await copies.list()).map((c) => c.createdAtMs)).toEqual([NOW + 5_000, NOW + 4_000, NOW + 3_000]);
    now += 31 * 86_400_000;
    expect(await copies.list()).toEqual([]);
    expect(store.items).toEqual([]);
    await copies.save(db.raw, "restore");
    await copies.clear();
    expect(store.items).toEqual([]);
  });
});

describe("Delete everything on this device really deletes it (D275)", () => {
  // @spec: prompts/BP-01b-google-signin-drive-backup.md "Local database removed; Drive backups untouched"
  it("keeps the do-not-email list first, then removes everything else, the database last", async () => {
    db = await openMemoryDb();
    await db.query("insert into suppression_global (domain_hash, reason) values (repeat('b', 64), 'reply_opt_out')");
    const keep = memoryBackend();
    const order: string[] = [];
    const step = (n: string) => async () => {
      order.push(`${n}:${(await openKeepStore(keep).read()).suppression.length}`);
    };
    const r = await deleteDevice({ db, keep, closeOtherTabs: step("tabs"), clearFiles: step("files"), clearKey: step("key"), clearSafetyCopies: step("copies"), dropDatabase: step("database") });
    expect(r).toEqual({ ok: true });
    expect(order[0]).toBe("tabs:1");
    expect(order[order.length - 1]).toBe("database:1");
    expect(order.map((o) => o.split(":")[0]).sort()).toEqual(["copies", "database", "files", "key", "tabs"]);
    expect((await openKeepStore(keep).read()).pepper).toMatch(/^[0-9a-f]{64}$/);
  });

  // @spec: prompts/BP-01b-google-signin-drive-backup.md "Local database removed; Drive backups untouched"
  it("if the do-not-email list can't be kept, or the database can't be removed, it says so and never claims it was deleted", async () => {
    db = await openMemoryDb();
    await db.query("insert into suppression_global (domain_hash, reason) values (repeat('c', 64), 'reply_opt_out')");
    let dropped = 0;
    const nothing = async () => undefined;
    const base = { db, closeOtherTabs: nothing, clearFiles: nothing, clearKey: nothing, clearSafetyCopies: nothing };
    const broken = { ...memoryBackend(), set: async () => { throw new Error("full"); } };
    const a = await deleteDevice({ ...base, keep: broken, dropDatabase: async () => void dropped++ });
    expect(a.ok).toBe(false);
    expect(dropped).toBe(0);
    const b = await deleteDevice({ ...base, keep: memoryBackend(), dropDatabase: async () => { throw new Error("open in another tab"); } });
    expect(b).toMatchObject({ ok: false, message: expect.stringMatching(/other tabs/) });
  });
});
