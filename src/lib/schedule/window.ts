/**
 * Recipient working hours (GC-B5, D461): sends go out Mon–Fri 08:00–18:00 in the RECIPIENT's
 * IANA zone, never the founder's. The zone is the person's (a sourced fact), else the account
 * HQ's, else nobody guesses: the step waits and asks (AI-45, JOB-31 per D461).
 * Pure functions on epoch ms; local time comes from Intl only (no Date arithmetic on wall time).
 */

export const WORK_HOURS = { start: 8, end: 18 } as const;
export const DEFAULT_WEEKEND: readonly number[] = [0, 6];

const MIN = 60_000;
const DAY = 24 * 60 * MIN;

const formatters = new Map<string, Intl.DateTimeFormat>();
function fmt(zone: string): Intl.DateTimeFormat {
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    });
    formatters.set(zone, f);
  }
  return f;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export interface LocalParts {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  weekday: number;
}

/** Wall-clock parts of an instant in an IANA zone. */
export function localParts(ms: number, zone: string): LocalParts {
  let y = 0, mo = 0, d = 0, h = 0, mi = 0, weekday = 0;
  for (const p of fmt(zone).formatToParts(ms)) {
    switch (p.type) {
      case "year": y = Number(p.value); break;
      case "month": mo = Number(p.value); break;
      case "day": d = Number(p.value); break;
      case "hour": h = Number(p.value); break;
      case "minute": mi = Number(p.value); break;
      case "weekday": weekday = WEEKDAYS.indexOf(p.value); break;
      default: break;
    }
  }
  return { y, mo, d, h, mi, weekday };
}

const IANA_SHAPE = /^(UTC|[A-Z][A-Za-z_]+(\/[A-Za-z0-9_+-]+){1,2})$/;

/** True only for an IANA zone name the runtime knows ("Europe/London"); never "PST" or "+05:30". */
export function validZone(zone: unknown): zone is string {
  if (typeof zone !== "string" || !IANA_SHAPE.test(zone)) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Countries whose weekend is not Saturday–Sunday (0 = Sunday … 6 = Saturday). */
const WEEKENDS: Record<string, number[]> = {
  SA: [5, 6], KW: [5, 6], QA: [5, 6], BH: [5, 6], OM: [5, 6], JO: [5, 6], EG: [5, 6], IQ: [5, 6],
  YE: [5, 6], DZ: [5, 6], LY: [5, 6], SD: [5, 6], SY: [5, 6], IL: [5, 6], IR: [5], AF: [4, 5],
};

export function weekendFor(country: string | null | undefined): number[] {
  const c = (country ?? "").trim().toUpperCase();
  return [...(WEEKENDS[c] ?? DEFAULT_WEEKEND)];
}

export function inWindow(ms: number, zone: string, weekend: readonly number[] = DEFAULT_WEEKEND): boolean {
  const l = localParts(ms, zone);
  return !weekend.includes(l.weekday) && l.h >= WORK_HOURS.start && l.h < WORK_HOURS.end;
}

/** UTC instant of a local wall time; on a DST gap the first instant after it. */
export function zonedTime(zone: string, y: number, mo: number, d: number, h: number, mi = 0): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let ms = guess;
  for (let i = 0; i < 3; i++) {
    const l = localParts(ms, zone);
    const asUtc = Date.UTC(l.y, l.mo - 1, l.d, l.h, l.mi);
    const next = ms + (guess - asUtc);
    if (next === ms) return ms;
    ms = next;
  }
  return ms;
}

/** The first instant at or after `nowMs` inside the recipient's window. */
export function nextWindowStart(nowMs: number, zone: string, weekend: readonly number[] = DEFAULT_WEEKEND): number {
  if (inWindow(nowMs, zone, weekend)) return nowMs;
  const l = localParts(nowMs, zone);
  // Walk local calendar days from today: the day's 08:00 if it is a workday and still ahead.
  for (let k = 0; k < 10; k++) {
    // Calendar arithmetic on a UTC noon instant (no Date objects outside the clock, CC-25).
    const { y, mo, d, weekday } = localParts(Date.UTC(l.y, l.mo - 1, l.d + k, 12), "UTC");
    if (weekend.includes(weekday)) continue;
    let t = zonedTime(zone, y, mo, d, WORK_HOURS.start, 0);
    if (t < nowMs) continue;
    // A DST gap at 08:00 (none known, but never trust it): step forward to the window.
    for (let g = 0; g < 8 && !inWindow(t, zone, weekend); g++) t += 15 * MIN;
    if (inWindow(t, zone, weekend)) return t;
  }
  throw new Error(`no working window within 10 days in ${zone}`);
}

/** Last instant (exclusive) of the window that contains `ms`. */
export function windowEnd(ms: number, zone: string): number {
  const l = localParts(ms, zone);
  return zonedTime(zone, l.y, l.mo, l.d, WORK_HOURS.end, 0);
}

export type ZoneChoice = { zone: string; source: "person" | "hq" } | { zone: null; ask: true };

/** The person's zone, else the account HQ's, else wait and ask. Never the founder's zone. */
export function recipientZone(i: { personZone: string | null | undefined; hqZone: string | null | undefined }): ZoneChoice {
  if (validZone(i.personZone)) return { zone: i.personZone, source: "person" };
  if (validZone(i.hqZone)) return { zone: i.hqZone, source: "hq" };
  return { zone: null, ask: true };
}

/** City of a zone in plain words: "Europe/London" -> "London". */
export function zoneCity(zone: string): string {
  const last = zone.split("/").pop() ?? zone;
  return last.replace(/_/g, " ");
}

/** "Tue 08:00 London time": the time as the recipient sees it, with their place named (UI-33). */
export function formatSendTime(ms: number, zone: string): string {
  const l = localParts(ms, zone);
  const hh = String(l.h).padStart(2, "0");
  const mm = String(l.mi).padStart(2, "0");
  return `${WEEKDAYS[l.weekday]} ${hh}:${mm} ${zoneCity(zone)} time`;
}

export { DAY as DAY_MS };
