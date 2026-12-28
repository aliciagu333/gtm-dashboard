/** The safety copies' own browser database (D274), outside PGlite so replacing that never touches them. */
import type { SafetyCopy, SafetyStore } from "./safety-copy";

const DB = "gtm-safety";
const STORE = "copies";

export function idbSafetyStore(): SafetyStore {
  const open = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  const run = async <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> => {
    const db = await open();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result as T);
        tx.onerror = tx.onabort = () => reject(tx.error ?? req.error);
      });
    } finally {
      db.close();
    }
  };
  return {
    all: () => run<SafetyCopy[]>("readonly", (s) => s.getAll()),
    put: (c) => run<void>("readwrite", (s) => s.put(c)),
    del: (id) => run<void>("readwrite", (s) => s.delete(id)),
  };
}
