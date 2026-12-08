/**
 * Periods for learning (DB-63, D544): every day and week is half-open [start, end) in the
 * founder's time zone, so an event exactly at midnight or at Monday 00:00 lands in one period
 * only. Weeks are ISO weeks (Monday first).
 */
export interface Range {
  startMs: number;
  endMs: number;
}

/** The one SQL range form for timestamps (never BETWEEN): bind $2 = start, $3 = end. */
export const RANGE_SQL = "at >= $2 and at < $3";

const DAY_MS = 86_400_000;
const fmtCache = new Map<string, Intl.DateTimeFormat>();

function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    fmtCache.set(tz, f);
  }
  return f;
}

interface LocalParts {
  y: number;
  m: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

function localParts(ms: number, tz: string): LocalParts {
  const out: Record<string, number> = {};
  for (const p of fmt(tz).formatToParts(ms)) if (p.type !== "literal") out[p.type] = Number(p.value);
  return { y: out.year, m: out.month, d: out.day, h: out.hour % 24, mi: out.minute, s: out.second };
}

/** Offset of the zone from UTC at an instant, in ms (local = utc + offset). */
function offsetMs(ms: number, tz: string): number {
  const p = localParts(ms, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/** The instant of local 00:00 on a calendar date (month 1-12; day may overflow). */
function localMidnight(y: number, m: number, d: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d);
  let ms = guess - offsetMs(guess, tz);
  ms = guess - offsetMs(ms, tz);
  return ms;
}

export function dayRange(atMs: number, tz: string): Range {
  const p = localParts(atMs, tz);
  return { startMs: localMidnight(p.y, p.m, p.d, tz), endMs: localMidnight(p.y, p.m, p.d + 1, tz) };
}

/** ISO weekday 1 (Mon) … 7 (Sun) of a calendar date. */
function isoDow(y: number, m: number, d: number): number {
  const dow = (((Math.floor(Date.UTC(y, m - 1, d) / DAY_MS) + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday
  return dow === 0 ? 7 : dow;
}

/** "YYYY-Www": the ISO week of the instant's local date. */
export function weekKey(atMs: number, tz: string): string {
  const p = localParts(atMs, tz);
  const dayUtc = Date.UTC(p.y, p.m - 1, p.d);
  const thursday = dayUtc + (4 - isoDow(p.y, p.m, p.d)) * DAY_MS;
  const isoYear = localParts(thursday, "UTC").y;
  const week = 1 + Math.floor((thursday - Date.UTC(isoYear, 0, 1)) / (7 * DAY_MS));
  return `${isoYear}-W${String(week).padStart(2, "0")}`;
}

/** Monday 00:00 local to the next Monday 00:00 local, half-open. */
export function weekRange(key: string, tz: string): Range {
  const m = /^(\d{4})-W(\d{2})$/.exec(key);
  if (!m) throw new Error(`not a week key: ${key}`);
  const y = Number(m[1]);
  const w = Number(m[2]);
  const jan4Dow = isoDow(y, 1, 4);
  const mondayDay = 4 - (jan4Dow - 1) + (w - 1) * 7; // day-of-January of the Monday (may overflow)
  return { startMs: localMidnight(y, 1, mondayDay, tz), endMs: localMidnight(y, 1, mondayDay + 7, tz) };
}

/** The week before the given one. */
export function previousWeekKey(key: string, tz: string): string {
  return weekKey(weekRange(key, tz).startMs - 1, tz);
}

/** ISO-8601 UTC string for an instant (no Date constructor outside the clock, CC-25). */
export function weekIsoOf(ms: number): string {
  const p = localParts(ms, "UTC");
  const two = (n: number) => String(n).padStart(2, "0");
  const milli = String(((ms % 1000) + 1000) % 1000).padStart(3, "0");
  return `${String(p.y).padStart(4, "0")}-${two(p.m)}-${two(p.d)}T${two(p.h)}:${two(p.mi)}:${two(p.s)}.${milli}Z`;
}

export function inRange(tMs: number, r: Range): boolean {
  return tMs >= r.startMs && tMs < r.endMs;
}

/** ISO weekday (1 Mon … 7 Sun) of the instant in the zone. */
export function localWeekday(atMs: number, tz: string): number {
  const p = localParts(atMs, tz);
  return isoDow(p.y, p.m, p.d);
}

/** Short local date, e.g. "Nov 30", for lesson periods. */
export function shortDate(ms: number, tz: string, locale = "en-US"): string {
  return new Intl.DateTimeFormat(locale, { timeZone: tz, month: "short", day: "numeric" }).format(ms);
}
