/**
 * Calendar arithmetic on epoch milliseconds for the approval code, without constructing Date
 * objects (the clock rule, CC-25: time comes from src/lib/clock or the caller's nowMs).
 */
export const ONE_DAY_MS = 86_400_000;

/** "YYYY-MM-DD" (UTC) for an instant. Civil-from-days (H. Hinnant). */
export function utcDayKey(ms: number): string {
  const z = Math.floor(ms / ONE_DAY_MS) + 719_468;
  const era = Math.floor(z / 146_097);
  const doe = z - era * 146_097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36_524) - Math.floor(doe / 146_096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Midnight UTC of a "YYYY-MM-DD" day. */
export const dayStartMs = (day: string): number => Date.parse(`${day}T00:00:00Z`);

/** 0 = Sunday … 6 = Saturday, in UTC. 1970-01-01 was a Thursday. */
export const weekdayUtc = (ms: number): number => (((Math.floor(ms / ONE_DAY_MS) + 4) % 7) + 7) % 7;
