/**
 * The browser's private file storage for call recordings and transcripts (BP-30, D631). Files live
 * on this device only (the Origin Private File System): never in the database, never in a Drive
 * backup, never uploaded. The database keeps only a reference (meeting_recordings.file_key) and a
 * sha-256. Erasure, the purge, deleting a meeting and deleting the workspace remove the files;
 * a sweep removes any file whose reference is gone (e.g. after an erasure on another path).
 */
import type { Db } from "@/lib/db/open";

export interface PrivateFiles {
  put(name: string, bytes: Uint8Array): Promise<void>;
  get(name: string): Promise<Uint8Array | null>;
  del(name: string): Promise<void>;
  list(): Promise<string[]>;
}

const DIR = "gtm-recordings";
/** OPFS file names: one flat folder, keys made safe for a file name. */
const fileName = (key: string) => key.replace(/[^A-Za-z0-9_-]/g, "_");

/** The Origin Private File System, or null where the browser has none. */
export async function opfsPrivateFiles(): Promise<PrivateFiles | null> {
  const storage = (globalThis.navigator as Navigator | undefined)?.storage;
  if (!storage || typeof storage.getDirectory !== "function") return null;
  const root = await storage.getDirectory();
  const dir = await root.getDirectoryHandle(DIR, { create: true });
  const names = new Map<string, string>();
  return {
    async put(name, bytes) {
      const h = await dir.getFileHandle(fileName(name), { create: true });
      const w = await h.createWritable();
      await w.write(bytes as unknown as ArrayBuffer);
      await w.close();
      names.set(fileName(name), name);
    },
    async get(name) {
      try {
        const f = await (await dir.getFileHandle(fileName(name))).getFile();
        return new Uint8Array(await f.arrayBuffer());
      } catch {
        return null;
      }
    },
    async del(name) {
      await dir.removeEntry(fileName(name)).catch(() => undefined);
    },
    async list() {
      const out: string[] = [];
      for await (const n of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) out.push(names.get(n) ?? n);
      return out;
    },
  };
}

/**
 * D223: where the browser has no usable private file system (Safari private windows and Safari
 * before 26 refuse it or lack writable files), the same files go in a small IndexedDB database of
 * their own on this device: still never in the workspace database, a backup or an upload.
 */
export function idbPrivateFiles(): PrivateFiles | null {
  if (typeof indexedDB === "undefined") return null;
  const open = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open("gtm-recordings", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("files");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = fn(db.transaction("files", mode).objectStore("files"));
        request.onsuccess = () => resolve(request.result as T);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  };
  return {
    put: (name, bytes) => tx<unknown>("readwrite", (s) => s.put(bytes.slice(), name)).then(() => undefined),
    get: (name) => tx<Uint8Array | undefined>("readonly", (s) => s.get(name)).then((v) => (v ? new Uint8Array(v) : null)),
    del: (name) => tx<unknown>("readwrite", (s) => s.delete(name)).then(() => undefined),
    list: () => tx<IDBValidKey[]>("readonly", (s) => s.getAllKeys()).then((keys) => keys.map(String)),
  };
}

/** This device's private file store: the private file system where it works, else IndexedDB (D223). */
export async function devicePrivateFiles(): Promise<PrivateFiles | null> {
  const opfs = await opfsPrivateFiles().catch(() => null);
  const writable = typeof FileSystemFileHandle !== "undefined" && typeof (FileSystemFileHandle.prototype as { createWritable?: unknown }).createWritable === "function";
  return opfs && writable ? opfs : idbPrivateFiles();
}

export async function deleteFiles(files: PrivateFiles | undefined, keys: readonly string[]): Promise<void> {
  if (!files) return;
  for (const k of keys) await files.del(k);
}

/** Remove every private file that no recording row points at any more. */
export async function sweepOrphanFiles(db: Pick<Db, "query">, files: PrivateFiles | undefined): Promise<number> {
  if (!files) return 0;
  const known = new Set(
    (await db.query<{ k: string }>("select file_key as k from meeting_recordings")).rows.flatMap((r) => [r.k, fileName(r.k)]),
  );
  let n = 0;
  for (const name of await files.list()) {
    if (!known.has(name)) {
      await files.del(name);
      n++;
    }
  }
  return n;
}
