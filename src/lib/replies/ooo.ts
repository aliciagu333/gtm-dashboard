/**
 * Out-of-office pauses (GC-C2): only a reply BP-03e marked auto by its headers pauses, and only
 * that contact's steps, until the return date + 2 days, or 7 days when no date can be read.
 * Dates are read by code from the reply's new text, in the founder's zone; no model is needed.
 */

const WEEKDAYS: Record<string, number> = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
  sonntag: 0, montag: 1, dienstag: 2, mittwoch: 3, donnerstag: 4, freitag: 5, samstag: 6,
  dimanche: 0, lundi: 1, mardi: 2, mercredi: 3, jeudi: 4, vendredi: 5, samedi: 6,
  domingo: 0, lunes: 1, martes: 2, miércoles: 3, miercoles: 3, jueves: 4, viernes: 5, sábado: 6, sabado: 6,
};

const MONTHS: Record<string, number> = {
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  jan: 1, feb: 2, mar: 3, apr: 4, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
  januar: 1, februar: 2, märz: 3, mai: 5, juni: 6, juli: 7, oktober: 10, dezember: 12,
  janvier: 1, février: 2, fevrier: 2, mars: 3, avril: 4, juin: 6, juillet: 7, août: 8, aout: 8, septembre: 9, octobre: 10, novembre: 11, décembre: 12, decembre: 12,
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

const DAY_MS = 86_400_000;

/** The calendar date (YYYY-MM-DD) of an instant in a zone. */
export function localDate(ms: number, zone: string): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(ms);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

/** Add days to a YYYY-MM-DD date (calendar arithmetic, no zone). */
export function oooAddDays(date: string, days: number): string {
  return localDate(Date.parse(`${date}T00:00:00.000Z`) + days * DAY_MS, "UTC");
}

const iso = (y: number, m: number, d: number): string | null => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const s = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const t = Date.parse(`${s}T00:00:00.000Z`);
  return Number.isFinite(t) && localDate(t, "UTC") === s ? s : null;
};

/** The next date on or after `from` (exclusive of the same day) with that day of month. */
function nextDayOfMonth(from: string, day: number, month?: number): string | null {
  const [y, m] = from.split("-").map(Number);
  for (let k = 0; k < 14; k++) {
    const mm = month ?? ((m - 1 + k) % 12) + 1;
    const yy = month ? y + k : y + Math.floor((m - 1 + k) / 12);
    const c = iso(yy, mm, day);
    if (c && c > from) return c;
    if (month && k > 1) break;
  }
  return null;
}

/** The return date an out-of-office text names, or null. Relative to when it was received. */
export function returnDateFrom(text: string, receivedAtMs: number, zone: string): string | null {
  const today = localDate(receivedAtMs, zone);
  const t = text.toLowerCase();
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(t);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /\b(\d{1,2})\.(\d{1,2})\.(\d{4})\b/.exec(t);
  if (m) return iso(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /(\d{1,2})月(\d{1,2})日/.exec(t);
  if (m) return nextDayOfMonth(today, Number(m[2]), Number(m[1]));
  const monthNames = Object.keys(MONTHS).join("|");
  m = new RegExp(`\\b(${monthNames})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b`, "u").exec(t);
  if (m) return nextDayOfMonth(today, Number(m[2]), MONTHS[m[1]]);
  m = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th|\\.)?\\s+(?:de\\s+)?(${monthNames})\\b`, "u").exec(t);
  if (m) return nextDayOfMonth(today, Number(m[1]), MONTHS[m[2]]);
  m = /\bthe (\d{1,2})(?:st|nd|rd|th)\b/.exec(t);
  if (m) return nextDayOfMonth(today, Number(m[1]));
  const dayNames = Object.keys(WEEKDAYS).join("|");
  m = new RegExp(`(?:^|[^\\p{L}])(${dayNames})(?![\\p{L}])`, "u").exec(t);
  if (m) {
    const want = WEEKDAYS[m[1]];
    const dow = (Math.floor(Date.parse(`${today}T00:00:00.000Z`) / DAY_MS) + 4) % 7; // 1970-01-01 was a Thursday
    const ahead = ((want - dow + 7) % 7) || 7;
    return oooAddDays(today, ahead);
  }
  if (/\btomorrow\b|\bmorgen\b|\bdemain\b|\bmañana\b/.test(t)) return oooAddDays(today, 1);
  if (/\bnext week\b/.test(t)) return oooAddDays(today, 7);
  return null;
}

/** GC-C2: resume on the return date + 2 days, or 7 days after receipt without a date. */
export function oooResumeDate(args: { receivedAtMs: number; returnDate: string | null; zone: string }): string {
  if (args.returnDate) return oooAddDays(args.returnDate, 2);
  return oooAddDays(localDate(args.receivedAtMs, args.zone), 7);
}
