/**
 * Copies of the database kept on this device (D274, DB-109): one before an update changes how
 * older data is stored, and one before a restore replaces what is here. They need no Google
 * sign-in, so a founder who opens a new version signed out is covered too. The last three are kept,
 * for at most 30 days. Erasing a person, deleting the workspace and "Delete everything on this
 * device" clear them (rights-view.ts, rights/delete-device.ts).
 */
import type { PgClient } from "./client";
import { PgliteClient } from "./client";

export type SafetyReason = "upgrade" | "restore";

export interface SafetyCopy {
  id: string;
  createdAtMs: number;
  schemaVersion: number;
  reason: SafetyReason;
  bytes: Uint8Array;
}

/** Where the copies live: IndexedDB in the browser (safety-copy-idb.ts), memory in tests. */
export interface SafetyStore {
  all(): Promise<SafetyCopy[]>;
  put(c: SafetyCopy): Promise<void>;
  del(id: string): Promise<void>;
}

const KEEP = 3;
const MAX_AGE_MS = 30 * 86_400_000;

export function createSafetyCopies(store: SafetyStore, o: { nowMs: () => number }) {
  /** Drops what is past its limit; returns the rest, newest first. */
  const pruned = async (): Promise<SafetyCopy[]> => {
    const all = (await store.all()).sort((a, b) => b.createdAtMs - a.createdAtMs);
    const keep = all.filter((c, i) => i < KEEP && o.nowMs() - c.createdAtMs <= MAX_AGE_MS);
    for (const c of all) if (!keep.includes(c)) await store.del(c.id);
    return keep;
  };

  const save = async (client: PgClient, reason: SafetyReason): Promise<Uint8Array> => {
    if (!(client instanceof PgliteClient)) throw new Error("only a real database can be copied");
    const v = await client.query<{ v: number | null }>("select max(version)::int as v from schema_version");
    const bytes = new Uint8Array(await (await client.dump()).arrayBuffer());
    const createdAtMs = o.nowMs();
    await store.put({ id: `${reason}-${createdAtMs}`, createdAtMs, schemaVersion: Number(v.rows[0].v ?? 0), reason, bytes });
    await pruned();
    return bytes;
  };

  return {
    save,
    async list(): Promise<Omit<SafetyCopy, "bytes">[]> {
      return (await pruned()).map(({ id, createdAtMs, schemaVersion, reason }) => ({ id, createdAtMs, schemaVersion, reason }));
    },
    async read(id: string): Promise<Uint8Array | null> {
      return (await store.all()).find((c) => c.id === id)?.bytes ?? null;
    },
    async clear(): Promise<void> {
      for (const c of await store.all()) await store.del(c.id);
    },
    /**
     * For runMigrations' beforeMigrate: one copy before the first pending step of an existing
     * database. Each step is its own transaction, so when this device has no room for the copy the
     * update still runs; stopping there would lock the founder out of their own data.
     */
    beforeUpgrade(client: PgClient): () => Promise<void> {
      let done = false;
      return async () => {
        if (done) return;
        done = true;
        const r = await client.query<{ n: number }>("select count(*)::int as n from schema_version");
        if (Number(r.rows[0].n) === 0) return; // a new browser: nothing to keep
        await save(client, "upgrade").catch(() => undefined);
      };
    },
  };
}
export type SafetyCopies = ReturnType<typeof createSafetyCopies>;
