/**
 * Replacing or deleting this browser's database with other tabs open (D275). Every tab holds one
 * shared lock for as long as it uses the database. A tab that must replace or delete it asks the
 * others to reload, waits until it is alone, and only then touches it; the reloaded tabs wait for
 * the lock before opening anything. Without this a second tab kept its old copy open and wrote it
 * back over a restore, and a deletion never happened.
 */
const LOCK = "gtm-database";
const CHANNEL = "gtm-workspace";
const ALONE_TIMEOUT_MS = 15_000;
/** In localStorage while the database is being replaced (restore-cut.ts): "copy" or "none". */
export const REPLACING_KEY = "gtm.replacing";

/** Set just before the old database goes, cleared once the new one has opened. */
export function markReplacing(mark: "copy" | "none" | null): void {
  try {
    if (mark) localStorage.setItem(REPLACING_KEY, mark);
    else localStorage.removeItem(REPLACING_KEY);
  } catch {
    // Storage is blocked: a restore cut off half way can't be noticed, everything else works.
  }
}
export function restoreWasCut(): boolean {
  try {
    return localStorage.getItem(REPLACING_KEY) !== null;
  } catch {
    return false;
  }
}

const locks = (): LockManager | null => (typeof navigator !== "undefined" && navigator.locks ? navigator.locks : null);

let release: (() => void) | null = null;
/** One channel per page: a page never hears its own message, but it would hear a second channel's. */
let channel: BroadcastChannel | null = null;

function hold(mode: LockMode, signal?: AbortSignal): Promise<() => void> {
  return new Promise((resolve, reject) => {
    const l = locks();
    if (!l) return resolve(() => undefined);
    l.request(LOCK, { mode, signal }, () => new Promise<void>((done) => resolve(done))).catch(reject);
  });
}

/** Call before the database is opened: waits out a replacement and takes this tab's share. */
export async function joinDatabase(): Promise<void> {
  if (!release) release = await hold("shared");
  if (typeof BroadcastChannel === "undefined" || channel) return;
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e: MessageEvent) => {
    const type = (e.data as { type?: string } | null)?.type;
    if (type === "db_replacing") window.location.reload();
  };
}

/** The other tabs reload, and wait there while this one replaces or deletes the database. */
export function askOtherTabsToLetGo(): void {
  channel?.postMessage({ type: "db_replacing" });
}

export class OtherTabsOpen extends Error {
  constructor() {
    super("another tab is still using the database");
    this.name = "OtherTabsOpen";
  }
}

/**
 * Asks the other tabs to let go, waits until this tab is alone, then runs `fn`. Throws
 * OtherTabsOpen. With `untilReload` the others stay out until this page reloads: after a
 * replacement this page has the new database open itself, outside the shared worker.
 */
export async function withDatabaseAlone<T>(fn: () => Promise<T>, o: { untilReload: boolean }): Promise<T> {
  release?.();
  release = null;
  askOtherTabsToLetGo();
  let done: () => void;
  try {
    done = await hold("exclusive", AbortSignal.timeout(ALONE_TIMEOUT_MS));
  } catch {
    release = await hold("shared");
    throw new OtherTabsOpen();
  }
  let finished = false;
  try {
    const out = await fn();
    finished = true;
    return out;
  } finally {
    if (!finished || !o.untilReload) {
      done();
      release = await hold("shared");
    }
  }
}

/** Deletes one IndexedDB database and resolves only when it is gone. */
export function dropBrowserDb(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.deleteDatabase(name);
    const timer = setTimeout(() => reject(new Error("the database is still open")), ALONE_TIMEOUT_MS);
    req.onsuccess = () => {
      clearTimeout(timer);
      resolve();
    };
    req.onerror = () => {
      clearTimeout(timer);
      reject(req.error ?? new Error("the database could not be deleted"));
    };
  });
}
