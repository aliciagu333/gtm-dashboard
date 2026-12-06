/**
 * The single retry layer (AGENTS §1, bugs AI-19/AI-20/AI-71). One place decides whether to
 * retry and how long to wait, so no caller can stack its own retries on top. At most
 * MAX_ATTEMPTS tries; a non-retryable error stops immediately; the wait honours a server
 * retry-after, else exponential backoff with jitter; there is no sleep after the last attempt.
 */
export const MAX_ATTEMPTS = 3;
export const BASE_BACKOFF_MS = 500;

export interface AttemptError {
  retryable: boolean;
  retryAfterMs?: number | null;
  [k: string]: unknown;
}

export type AttemptResult<T> = { ok: true; value: T } | { ok: false; error: AttemptError };

export interface RetryDeps {
  sleep: (ms: number) => Promise<void>;
  nowMs?: () => number;
  maxAttempts?: number;
  /** Injectable jitter source (0..1); defaults to Math.random. */
  jitter?: () => number;
}

export interface RetryOutcome<T> {
  value: T | null;
  attempts: number;
  gaveUp: boolean;
  lastError: AttemptError | null;
}

export async function withRetry<T>(
  attempt: (n: number) => Promise<AttemptResult<T>>,
  deps: RetryDeps,
): Promise<RetryOutcome<T>> {
  const max = deps.maxAttempts ?? MAX_ATTEMPTS;
  const jitter = deps.jitter ?? Math.random;
  let lastError: AttemptError | null = null;

  for (let n = 1; n <= max; n++) {
    const r = await attempt(n);
    if (r.ok) return { value: r.value, attempts: n, gaveUp: false, lastError: null };
    lastError = r.error;
    if (!r.error.retryable) return { value: null, attempts: n, gaveUp: true, lastError };
    if (n < max) {
      const backoff =
        r.error.retryAfterMs != null
          ? r.error.retryAfterMs
          : Math.round(BASE_BACKOFF_MS * 2 ** (n - 1) + jitter() * BASE_BACKOFF_MS);
      await deps.sleep(backoff);
    }
  }
  return { value: null, attempts: max, gaveUp: true, lastError };
}
