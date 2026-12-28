/**
 * When the tab that holds the database closes, PGlite 0.5.16 rejects what the other tabs were
 * waiting for, but its own clean-up then asks the next holder to release a lock before that holder
 * is listening. That message is lost and the query never ends: a backup hung for good, and "Restore
 * a version" waited behind it (D276). Here the whole step ends as soon as the holder changes, with
 * PGlite's own error, which reads and writeOnce already retry (DB-108).
 */
interface SharedDb {
  waitReady: Promise<void>;
  onLeaderChange(callback: () => void): () => void;
  _runExclusiveQuery<T>(fn: () => Promise<T>): Promise<T>;
  _runExclusiveTransaction<T>(fn: () => Promise<T>): Promise<T>;
  syncToFs(): Promise<void>;
  dumpDataDir(compression?: "none" | "gzip" | "auto"): Promise<File | Blob>;
}

export function endOnLeaderChange<P extends object>(pg: P, leaderChanged: () => Error): P {
  const db = pg as unknown as SharedDb;
  const guard = <T>(run: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const off = db.onLeaderChange(() => {
        off();
        reject(leaderChanged());
      });
      run().then(resolve, reject).finally(off);
    });
  const query = db._runExclusiveQuery.bind(db);
  const transaction = db._runExclusiveTransaction.bind(db);
  const sync = db.syncToFs.bind(db);
  const dump = db.dumpDataDir.bind(db);
  db._runExclusiveQuery = (fn) => guard(() => query(fn));
  db._runExclusiveTransaction = (fn) => guard(() => transaction(fn));
  // These two don't wait for a connected holder by themselves, so their message can be lost as well.
  db.syncToFs = async () => {
    await db.waitReady;
    return guard(() => sync());
  };
  db.dumpDataDir = async (compression) => {
    await db.waitReady;
    return guard(() => dump(compression));
  };
  return pg;
}
