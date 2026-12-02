import { afterEach, describe, expect, it } from "vitest";
import {
  freezeClock,
  isClockFrozen,
  now,
  nowMs,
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
});
