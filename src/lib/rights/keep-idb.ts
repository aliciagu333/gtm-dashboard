/**
 * The keep store's own browser database (D560): a small IndexedDB database of its own, outside
 * PGlite, so it is never in a backup and survives the workspace database being dropped.
 */
import type { KvBackend } from "../ai/keystore";

const KEEP_DB = "gtm-keep";
const STORE = "kv";

export function keepIdbBackend(): KvBackend {
  const open = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open(KEEP_DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const tx = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = fn(db.transaction(STORE, mode).objectStore(STORE));
        request.onsuccess = () => resolve(request.result as T);
        request.onerror = () => reject(request.error);
      });
    } finally {
      db.close();
    }
  };
  return {
    get: (k) => tx<unknown>("readonly", (s) => s.get(k)).then((v) => v ?? null),
    set: (k, v) => tx<unknown>("readwrite", (s) => s.put(v, k)).then(() => undefined),
    del: (k) => tx<unknown>("readwrite", (s) => s.delete(k)).then(() => undefined),
  };
}

/** Deletes a whole IndexedDB database (the workspace's PGlite store), resolving when it is gone. */
export function dropIndexedDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}
