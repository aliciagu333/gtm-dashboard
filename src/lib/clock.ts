/**
 * The ONE clock (CC-25, DB-64). Every other module in src/ reads time from here;
 * lint (eslint.config.mjs `no-restricted-syntax`) bans `Date.now()` and `new Date()`
 * everywhere else, so time-dependent logic is deterministic and tests can freeze it.
 * This file is the single exception the lint rule allows.
 */
let frozenMs: number | null = null;
let shiftMs = 0;

/** Current time in epoch milliseconds (or the frozen value in tests). */
export function nowMs(): number {
  // eslint-disable-next-line no-restricted-syntax -- the one allowed clock source
  return frozenMs ?? Date.now() + shiftMs;
}

/** Test-only (BP-13b drills in the browser): run the clock this far ahead of real time. */
export function shiftClock(ms: number): void {
  shiftMs = ms;
}

/** Current time as a Date (or the frozen value in tests). */
export function now(): Date {
  // eslint-disable-next-line no-restricted-syntax -- the one allowed clock source
  return new Date(nowMs());
}

/** Test-only: freeze the clock at a fixed instant. */
export function freezeClock(instant: number | Date): void {
  frozenMs = typeof instant === "number" ? instant : instant.getTime();
}

/** Test-only: release a frozen clock. */
export function unfreezeClock(): void {
  frozenMs = null;
}

/** Test-only: whether the clock is currently frozen. */
export function isClockFrozen(): boolean {
  return frozenMs !== null;
}

/** An epoch-millisecond instant as an ISO 8601 UTC string (formatting only, reads no clock). */
export function isoAt(ms: number): string {
  // eslint-disable-next-line no-restricted-syntax -- formatting a given instant, not reading the time
  return new Date(ms).toISOString();
}
