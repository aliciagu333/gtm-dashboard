/** The storage errors the app tells apart, without the database code (UI-92). Re-exported by ./client. */
/** Thrown when the browser refuses to persist a write because storage is full (DB-105). */
export class QuotaExceededError extends Error {
  constructor(message = "Storage quota exceeded") {
    super(message);
    this.name = "QuotaExceededError";
  }
}

/** True for a QuotaExceededError or a native DOMException of the same name. */
export function isQuotaExceededError(e: unknown): boolean {
  if (e instanceof QuotaExceededError) return true;
  return (
    typeof e === "object" &&
    e !== null &&
    "name" in e &&
    (e as { name?: unknown }).name === "QuotaExceededError"
  );
}

/**
 * True when the tab that held the database closed mid-call and another tab took over (DB-108).
 * PGlite's worker protocol reports it as an error named LeaderChangedError / "Leader changed".
 */
export function isLeaderChangedError(e: unknown): boolean {
  if (typeof e !== "object" || e === null) return false;
  const x = e as { name?: unknown; message?: unknown };
  return x.name === "LeaderChangedError" || (typeof x.message === "string" && /^Leader changed\b/.test(x.message));
}

/** One closing tab can be announced twice to the tab that takes over, so one retry is not enough (D276). */
const HANDOVER_TRIES = 3;

/** Runs `run`; when the tab holding the database closed meanwhile, waits for the new one and runs it again. */
export async function acrossLeaderChange<T>(ready: () => Promise<void>, run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (e) {
      if (!isLeaderChangedError(e) || attempt === HANDOVER_TRIES) throw e;
      await ready();
    }
  }
}
