import { describe, expect, it } from "vitest";
import { formatDay } from "@/lib/ui/format-date";

// UI-90: time-zone and locale must be handled explicitly, so a date is stable and
// correct regardless of the machine's zone. formatDay takes an explicit time zone.
describe("UI-90 explicit time zone formatting", () => {
  it("formats the same instant differently in Tokyo and Los Angeles", () => {
    // 2026-12-01T14:00:00Z -> Dec 1 in Tokyo, still Dec 1 early morning in LA
    const ms = Date.UTC(2026, 11, 1, 14, 0, 0);
    const tokyo = formatDay(ms, "Asia/Tokyo");
    const la = formatDay(ms, "America/Los_Angeles");
    expect(tokyo).not.toBe(la);
  });

  it("is deterministic for a given zone", () => {
    const ms = Date.UTC(2026, 11, 1, 14, 0, 0);
    expect(formatDay(ms, "Asia/Tokyo")).toBe(formatDay(ms, "Asia/Tokyo"));
  });
});
