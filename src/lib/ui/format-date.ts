/**
 * Time-zone-explicit date/time formatting (UI-90). An instant is always rendered for an
 * explicit time zone, so it is stable and correct regardless of the machine's zone (CC-25 /
 * UI-33). The local time of day is included, so the SAME instant reads differently in two
 * zones (e.g. late evening in Tokyo vs. early morning in Los Angeles).
 */
export function formatDay(ms: number, timeZone: string, locale = "en-US"): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: "long",
    day: "numeric",
    month: "long",
    hour: "numeric",
    minute: "2-digit",
  }).format(ms);
}
