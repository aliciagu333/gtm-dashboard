import { describe, expect, it } from "vitest";
import { formatCount } from "@/lib/ui/format-number";
import { formatShortDate } from "@/lib/ui/format-date";
import { countLine } from "@/lib/accounts/segments";

// UI-70 (re-tested at BP-05b; home BP-19): number and date locale mismatch. Accounts shows
// counts and "last contacted" dates in the user's locale, with an explicit locale and zone.
//
// API fixed here: formatCount(n, locale) (Intl.NumberFormat); formatShortDate(ms, timeZone,
// locale) (day, short month, year; explicit zone, never the machine's).
const DEC_6_2026_NOON_UTC = Date.UTC(2026, 11, 6, 12);

describe("UI-70 locale-aware numbers and dates on Accounts", () => {
  it("counts use the locale's grouping", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-70 "`Intl.NumberFormat` with explicit locale"
    expect(formatCount(1234, "en-US")).toBe("1,234");
    expect(formatCount(1234, "de-DE")).toBe("1.234");
    expect(formatCount(1234567, "fr-FR").replace(/\s/g, " ")).toBe("1 234 567");
  });

  it("segment count lines use it too", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-70 "Locale-switch rendering test"
    expect(countLine(0, "replies", 1234, "de-DE")).toBe("0 replies from 1.234 accounts");
    expect(countLine(0, "replies", 1234, "en-US")).toBe("0 replies from 1,234 accounts");
  });

  it("dates render in the locale and the given zone, not the machine's", () => {
    // @spec: docs/spec/BUG_PREVENTION.md UI-70; UI-90 explicit time zone
    const us = formatShortDate(DEC_6_2026_NOON_UTC, "UTC", "en-US");
    const de = formatShortDate(DEC_6_2026_NOON_UTC, "UTC", "de-DE");
    expect(us).toMatch(/Dec/);
    expect(us).toMatch(/2026/);
    expect(de).toMatch(/Dez/);
    expect(de).not.toBe(us);
    // 23:30 UTC on Dec 6 is already Dec 7 in Tokyo
    const lateUtc = Date.UTC(2026, 11, 6, 23, 30);
    expect(formatShortDate(lateUtc, "Asia/Tokyo", "en-US")).toMatch(/\b7\b/);
    expect(formatShortDate(lateUtc, "America/Los_Angeles", "en-US")).toMatch(/\b6\b/);
  });
});
