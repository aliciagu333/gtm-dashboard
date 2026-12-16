/**
 * The sample in the browser (BP-24, D571). Whether this tab is in the sample is kept in
 * sessionStorage (it survives moving between pages, never another tab or a new visit), with who
 * entered it: a signed-in founder (back to their workspace) or a visitor (back to sign-in). The
 * sample database is its own IndexedDB database, deleted by "Clear sample data".
 */
export type SampleEntry = "founder" | "visitor";

const KEY = "gtm.sample";

export function sampleDbName(e2e: boolean): string {
  return e2e ? "gtm-dashboard-sample-e2e" : "gtm-dashboard-sample";
}

function store(): Storage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

export function sampleEntry(): SampleEntry | null {
  const v = store()?.getItem(KEY);
  return v === "founder" || v === "visitor" ? v : null;
}

export function enterSampleSession(entry: SampleEntry): void {
  store()?.setItem(KEY, entry);
}

export function leaveSampleSession(): void {
  store()?.removeItem(KEY);
}

function deleteIdb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    // Another tab still holds it open: it is deleted as soon as that tab lets go.
    req.onblocked = () => resolve();
  });
}

/**
 * Deletes the sample's IndexedDB database. PGlite names it after the data directory (today
 * "/pglite/<name>"); every database whose name ends with the sample's name is deleted, so a
 * change in that prefix still clears it. The real database's name never ends that way.
 */
export async function deleteSampleIdb(e2e: boolean): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const name = sampleDbName(e2e);
  const names = new Set<string>([`/pglite/${name}`]);
  try {
    for (const d of (await indexedDB.databases?.()) ?? []) if (d.name && d.name.endsWith(name)) names.add(d.name);
  } catch {
    // databases() is missing in an old browser: the known name above is still deleted.
  }
  for (const n of names) await deleteIdb(n);
}

/** The open sample database, so "Clear sample data" can close it before deleting it. */
let activeSample: { close: () => Promise<void> } | null = null;

export function setActiveSampleDb(db: { close: () => Promise<void> } | null): void {
  activeSample = db;
}

export async function closeActiveSampleDb(): Promise<void> {
  const db = activeSample;
  activeSample = null;
  await db?.close().catch(() => undefined);
}

/** Reload into (or out of) the sample. The storage marker is cleared first, so nothing reads the old page as ready. */
export function reloadForSample(): void {
  if (typeof document !== "undefined") delete document.body.dataset.storage;
  window.location.reload();
}

const CLEAR_KEY = "gtm.sample.clear";

/**
 * "Clear sample data" is finished on the next page load, before any database opens: the sample
 * database is never closed under a screen still reading it, and nothing holds it open when it is
 * deleted. Remembers who asked (a founder gets the audit row, a visitor none).
 */
export function requestSampleClear(entry: SampleEntry): void {
  store()?.setItem(CLEAR_KEY, entry);
}

export function takeSampleClear(): SampleEntry | null {
  const s = store();
  const v = s?.getItem(CLEAR_KEY);
  s?.removeItem(CLEAR_KEY);
  return v === "founder" || v === "visitor" ? v : null;
}
