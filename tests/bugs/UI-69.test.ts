// UI-69 (home BP-12b, also BP-11): IANA zones, not fixed offsets: New York's 08:00 is 12:00 UTC
// in March (EDT) and 13:00 UTC in November (EST).
import { describe, it, expect } from "vitest";
import { at } from "../support/sched";
import { nextWindowStart } from "@/lib/schedule/window";

describe("UI-69 the window converts across DST", () => {
  it("New York 08:00 in March and in November", () => {
    const mar = nextWindowStart(at("America/New_York", 2026, 3, 9, 6), "America/New_York");
    const nov = nextWindowStart(at("America/New_York", 2026, 11, 2, 6), "America/New_York");
    expect(mar).toBe(Date.UTC(2026, 2, 9, 12, 0));
    expect(nov).toBe(Date.UTC(2026, 10, 2, 13, 0));
  });
});
