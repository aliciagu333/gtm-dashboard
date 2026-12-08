/**
 * Meeting times (EM-66, JOB-24): a meeting is stored as a UTC instant plus the attendee's IANA
 * zone. The founder sees it in their own zone; any time written for the prospect names the
 * prospect's zone ("3:00 pm London time"), never a bare time.
 */
const WEEKDAY = new Map<string, Intl.DateTimeFormat>();

function fmt(zone: string): Intl.DateTimeFormat {
  let f = WEEKDAY.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      weekday: "long",
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
    WEEKDAY.set(zone, f);
  }
  return f;
}

interface Parts {
  weekday: string;
  day: string;
  month: string;
  time: string;
}

function parts(ms: number, zone: string): Parts {
  const p = Object.fromEntries(fmt(zone).formatToParts(ms).map((x) => [x.type, x.value]));
  const period = String(p.dayPeriod ?? "").toLowerCase().replace(/\./g, "");
  return { weekday: p.weekday, day: p.day, month: p.month, time: `${p.hour}:${p.minute} ${period}` };
}

/** "Los Angeles" from "America/Los_Angeles"; "UTC" stays "UTC". */
export function zoneCity(zone: string): string {
  const last = zone.split("/").pop() ?? zone;
  return last.replace(/_/g, " ");
}

export function isValidZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone.length > 0;
  } catch {
    return false;
  }
}

/** "Tuesday 3:00 pm London time": a slot written for the prospect, in their zone (EM-66). */
export function slotLine(ms: number, zone: string): string {
  const p = parts(ms, zone);
  return `${p.weekday} ${p.time} ${zoneCity(zone)} time`;
}

/** What the founder sees (their zone) and the attendee's own time with the zone named. */
export function meetingTimes(o: { startsAtMs: number; attendeeZone: string | null; founderZone: string }): { founder: string; attendee: string | null } {
  const f = parts(o.startsAtMs, o.founderZone);
  const founder = `${f.weekday} ${f.day} ${f.month}, ${f.time}`;
  if (!o.attendeeZone || !isValidZone(o.attendeeZone)) return { founder, attendee: null };
  const a = parts(o.startsAtMs, o.attendeeZone);
  return { founder, attendee: `${a.time} ${zoneCity(o.attendeeZone)} time` };
}

function offsetMs(utcMs: number, zone: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
      .formatToParts(utcMs)
      .map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute), Number(p.second));
  return asUtc - utcMs;
}

/**
 * A wall-clock time in `zone` to its UTC instant. Two passes settle the offset across a
 * daylight-saving change (a reschedule across the UK clock change keeps its 10:00 local).
 */
export function zonedWallToUtc(y: number, mo: number, d: number, h: number, mi: number, s: number, zone: string): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi, s);
  let t = guess - offsetMs(guess, zone);
  t = guess - offsetMs(t, zone);
  return t;
}

/** "2026-12-15T15:00" in `zone` to UTC ms, or null if it is not a valid date and time. */
export function localInputToUtc(local: string, zone: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m || !isValidZone(zone)) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const ms = zonedWallToUtc(y, mo, d, h, mi, 0, zone);
  return Number.isFinite(ms) ? ms : null;
}
