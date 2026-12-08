/**
 * Sample database marker (BP-24, F-S1-03, D571, Tier 1). The sample company lives in its own
 * database; this marks that database so nothing that belongs to the real workspace can be handed
 * it by mistake: the action wrapper refuses approve and send on it, the backup manager and the
 * real providers (events, north star, lessons, keep store) refuse to take it, and the export
 * refuses it. A plain WeakSet: the mark lives as long as the database object.
 */
const SAMPLE_DBS = new WeakSet<object>();

export class SampleDataError extends Error {
  constructor(what: string) {
    super(`${what} never uses sample data`);
    this.name = "SampleDataError";
  }
}

export function markSampleDb(db: object): void {
  SAMPLE_DBS.add(db);
}

export function isSampleDb(db: unknown): boolean {
  return typeof db === "object" && db !== null && SAMPLE_DBS.has(db);
}

/** Throws when handed the sample database: for backups, exports and the real providers. */
export function assertRealDb(db: unknown, what: string): void {
  if (isSampleDb(db)) throw new SampleDataError(what);
}
