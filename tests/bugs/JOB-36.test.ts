// JOB-36 (home BP-12b): the ramp counts local calendar days, not 24-hour blocks: gaps across a
// weekend or a DST change are counted in days.
//   @/lib/send/ramp  localDayDiff(aMs, bMs, zone) -> whole local days from a to b
import { describe, it, expect } from "vitest";
import { at } from "../support/sched";
import { localDayDiff } from "@/lib/send/ramp";

const LA = "America/Los_Angeles";

describe("JOB-36 calendar days", () => {
  it("71 hours across spring-forward are 3 days; 25 hours across fall-back are 1 day; 23:59 to 00:01 is 1 day", () => {
    expect(localDayDiff(at(LA, 2026, 3, 7, 12), at(LA, 2026, 3, 10, 12), LA)).toBe(3);
    expect(localDayDiff(at(LA, 2026, 10, 31, 12), at(LA, 2026, 11, 1, 12), LA)).toBe(1);
    expect(localDayDiff(at(LA, 2026, 12, 7, 23, 59), at(LA, 2026, 12, 8, 0, 1), LA)).toBe(1);
    expect(localDayDiff(at(LA, 2026, 12, 11, 9), at(LA, 2026, 12, 14, 9), LA)).toBe(3);
    expect(localDayDiff(at(LA, 2026, 12, 7, 0, 1), at(LA, 2026, 12, 7, 23, 59), LA)).toBe(0);
  });
});
