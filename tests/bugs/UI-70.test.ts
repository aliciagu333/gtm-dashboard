// UI-70 (home BP-19): counts, rates and periods follow the founder's locale (Intl with an explicit
// locale), so "1.234" in de-DE is one thousand two hundred thirty-four, never 1.234.
import { describe, expect, it } from "vitest";
import { displayRate, formatCount, formatPeriod } from "@/lib/learning/stats";

const START = Date.parse("2026-12-07T08:00:00Z");
const END = Date.parse("2026-12-14T08:00:00Z");

describe("UI-70 locale formatting", () => {
  it("formats counts in en-US and de-DE", () => {
    expect(formatCount(1234, "en-US")).toBe("1,234");
    expect(formatCount(1234, "de-DE")).toBe("1.234");
  });

  it("a rate shows localized counts and never mixes separators", () => {
    const en = displayRate({ events: 1234, trials: 5678, locale: "en-US" });
    const de = displayRate({ events: 1234, trials: 5678, locale: "de-DE" });
    expect(en.text).toContain("1,234 of 5,678");
    expect(de.text).toContain("1.234");
    expect(de.text).toContain("5.678");
    expect(de.text).not.toContain("1,234");
  });

  it("periods use the locale's month names and the founder's zone (end exclusive)", () => {
    const en = formatPeriod(START, END, { locale: "en-US", tz: "America/Los_Angeles" });
    const de = formatPeriod(START, END, { locale: "de-DE", tz: "America/Los_Angeles" });
    expect(en).toMatch(/Dec 7/);
    expect(en).toMatch(/Dec 13/);
    expect(en).not.toMatch(/Dec 14/);
    expect(de).toMatch(/7\.\s?Dez/);
  });
});
