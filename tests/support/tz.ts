// BP-12b pure test helpers (D462): the Intl-only local-time oracle, the DST zones and the
// constants, split out of tests/support/sched.ts so the pure Tier 1 tests (window, planner,
// message builder) import nothing from the database rigs and run before BP-07/09/11/12a merge.
// tests/support/sched.ts re-exports everything here; no assertion changed.
export const T0 = Date.parse("2026-12-07T17:00:00.000Z"); // Monday 09:00 in Los Angeles
export const FOUNDER = "founder@example.com";
export const MIN = 60_000;
export const HOUR = 60 * MIN;
export const DAY = 24 * 60 * 60_000;

/** Local wall-clock parts of an instant in an IANA zone (the test's own oracle). */
export function local(ms: number, zone: string): { y: number; mo: number; d: number; h: number; mi: number; weekday: number } {
  const f = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  });
  const p = Object.fromEntries(f.formatToParts(ms).map((x) => [x.type, x.value]));
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday);
  return { y: Number(p.year), mo: Number(p.month), d: Number(p.day), h: Number(p.hour), mi: Number(p.minute), weekday };
}

/** True when the instant is Mon–Fri 08:00–18:00 local (the prompt's default window). */
export function inDefaultWindow(ms: number, zone: string, weekend: number[] = [0, 6]): boolean {
  const l = local(ms, zone);
  return !weekend.includes(l.weekday) && l.h >= 8 && l.h < 18;
}

/** Find the UTC instant of a local wall-clock time (first match, minute resolution). */
export function at(zone: string, y: number, mo: number, d: number, h: number, mi = 0): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  for (let off = -16 * 60; off <= 16 * 60; off += 15) {
    const ms = guess - off * 60_000;
    const l = local(ms, zone);
    if (l.y === y && l.mo === mo && l.d === d && l.h === h && l.mi === mi) return ms;
  }
  throw new Error(`no local time ${y}-${mo}-${d} ${h}:${mi} in ${zone}`);
}

/** 20 zones for the DST property (JOB-30): both hemispheres, 30/45-minute offsets, Lord Howe's 30-minute DST. */
export const ZONES20 = [
  "America/Los_Angeles",
  "America/New_York",
  "America/St_Johns",
  "America/Sao_Paulo",
  "America/Santiago",
  "America/Havana",
  "Europe/London",
  "Europe/Dublin",
  "Europe/Berlin",
  "Africa/Cairo",
  "Asia/Jerusalem",
  "Asia/Riyadh",
  "Asia/Tehran",
  "Asia/Kolkata",
  "Asia/Kathmandu",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Australia/Lord_Howe",
  "Pacific/Auckland",
  "Pacific/Chatham",
] as const;

/** 2026 transition days the tests pin (US and EU). */
export const DST = {
  usSpring: "2026-03-08",
  usFall: "2026-11-01",
  euSpring: "2026-03-29",
  euFall: "2026-10-25",
};

