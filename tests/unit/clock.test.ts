import { afterEach, describe, expect, it } from "vitest";
import {
  freezeClock,
  isClockFrozen,
  now,
  nowMs,
  shiftClock,
  unfreezeClock,
} from "@/lib/clock";

afterEach(() => unfreezeClock());

describe("clock (CC-25)", () => {
  it("returns live time when not frozen", () => {
    expect(isClockFrozen()).toBe(false);
    const a = nowMs();
    expect(typeof a).toBe("number");
    expect(a).toBeGreaterThan(0);
  });

  it("freezes to a fixed instant for deterministic tests", () => {
    freezeClock(1_700_000_000_000);
    expect(isClockFrozen()).toBe(true);
    expect(nowMs()).toBe(1_700_000_000_000);
    expect(now().getTime()).toBe(1_700_000_000_000);
  });

  it("unfreezes", () => {
    freezeClock(1);
    unfreezeClock();
    expect(isClockFrozen()).toBe(false);
  });

  it("shifts the running clock ahead (browser drills), and a frozen clock still wins", () => {
    // eslint-disable-next-line no-restricted-syntax -- comparing against real time
    const before = Date.now();
    shiftClock(3_600_000);
    expect(nowMs()).toBeGreaterThanOrEqual(before + 3_600_000);
    freezeClock(5);
    expect(nowMs()).toBe(5);
    unfreezeClock();
    shiftClock(0);
    // eslint-disable-next-line no-restricted-syntax -- comparing against real time
    expect(nowMs()).toBeLessThan(Date.now() + 1_000);
  });
});
