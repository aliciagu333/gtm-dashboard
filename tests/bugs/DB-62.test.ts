// DB-62 (home BP-12b): "+5 every 3 clean days" counts local calendar days with sends and no
// health problem; a 23- or 25-hour DST day is one day, and a day with zero sends is not clean.
//   @/lib/send/ramp  countCleanDays(history: Array<{ day: "YYYY-MM-DD"; sent: number; bounces: number; complaints: number }>) -> number
import { describe, it, expect } from "vitest";
import { countCleanDays } from "@/lib/send/ramp";
import { rampCap } from "@/lib/send/caps";

describe("DB-62 the ramp follows the spec table", () => {
  it("golden: weekends and a DST Sunday", () => {
    const history = [
      { day: "2026-03-05", sent: 10, bounces: 0, complaints: 0 },
      { day: "2026-03-06", sent: 10, bounces: 0, complaints: 0 },
      { day: "2026-03-07", sent: 0, bounces: 0, complaints: 0 }, // Saturday, nothing sent: not clean
      { day: "2026-03-08", sent: 4, bounces: 0, complaints: 0 }, // DST Sunday (23 h): one day
      { day: "2026-03-09", sent: 10, bounces: 1, complaints: 0 }, // a bounce: not clean
      { day: "2026-03-10", sent: 10, bounces: 0, complaints: 0 },
    ];
    expect(countCleanDays(history)).toBe(4);
    expect(rampCap(countCleanDays(history))).toBe(15);
    expect(countCleanDays(history.slice(0, 3))).toBe(2);
    expect(rampCap(countCleanDays(history.slice(0, 3)))).toBe(10);
  });

  it("each day counts once even if listed twice", () => {
    expect(countCleanDays([{ day: "2026-11-01", sent: 5, bounces: 0, complaints: 0 }, { day: "2026-11-01", sent: 5, bounces: 0, complaints: 0 }])).toBe(1);
  });
});
