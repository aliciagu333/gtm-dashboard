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
