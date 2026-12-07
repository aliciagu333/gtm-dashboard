/**
 * Locale-aware counts (UI-70). Always an explicit locale, never the machine's default, so a
 * count reads "1,234" in en-US and "1.234" in de-DE.
 */
const cache = new Map<string, Intl.NumberFormat>();

export function formatCount(n: number, locale = "en-US"): string {
  let f = cache.get(locale);
  if (!f) {
    f = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    cache.set(locale, f);
  }
  return f.format(n);
}
