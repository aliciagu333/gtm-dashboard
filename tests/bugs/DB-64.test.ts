// DB-64: expiry is evaluated against an explicit instant (not a stale transaction start).
import { describe, it, expect } from "vitest";
import { isExpired } from "../../src/lib/db/freshness";

const DAY = 24 * 60 * 60 * 1000;

describe("DB-64 deterministic expiry", () => {
  it("is valid one second before the expiry and expired exactly at it", () => {
    const T = 1_700_000_000_000;
    const expires = T + 30 * DAY;
    expect(isExpired(expires, expires - 1000)).toBe(false);
    expect(isExpired(expires, expires)).toBe(true);
    expect(isExpired(expires, expires + 1000)).toBe(true);
  });
});
