// DB-63 (home BP-19): period boundaries are half-open, so an event exactly at local midnight
// (or the Monday 00:00 week boundary) is counted in exactly one period.
// API: @/lib/learning/period
//   weekKey(atMs, tz) -> "YYYY-Www" (ISO week in the founder's zone)
//   weekRange(key, tz) -> { startMs, endMs } (Monday 00:00 local, half-open)
//   dayRange(atMs, tz) -> { startMs, endMs }
//   inRange(tMs, range) -> boolean   (start <= t < end)
//   RANGE_SQL = "at >= $2 and at < $3" (the only range form; never BETWEEN)
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { dayRange, inRange, weekKey, weekRange, RANGE_SQL } from "@/lib/learning/period";

const TZ = "America/Los_Angeles";

describe("DB-63 half-open periods", () => {
  it("an event exactly at local midnight is counted in one day only", () => {
    // @spec: docs/spec/BUG_PREVENTION.md DB-63 "Given a send exactly at local midnight, Then counted once"
    const midnight = Date.parse("2026-12-03T08:00:00.000Z"); // 00:00 in Los Angeles (PST)
    const before = dayRange(midnight - 1, TZ);
    const after = dayRange(midnight, TZ);
    expect(after.startMs).toBe(midnight);
    expect(before.endMs).toBe(midnight);
    const hits = [before, after].filter((r) => inRange(midnight, r)).length;
    expect(hits).toBe(1);
  });

  it("an event exactly at Monday 00:00 belongs to the new week, not both", () => {
    // @spec: D544 "half-open weekly periods in the founder's zone (DB-63)"
    const monday = Date.parse("2026-12-07T08:00:00.000Z"); // Mon 00:00 PST
    const k = weekKey(monday, TZ);
    const prev = weekKey(monday - 1, TZ);
    expect(k).not.toBe(prev);
    const ranges = [weekRange(prev, TZ), weekRange(k, TZ)];
    expect(ranges.filter((r) => inRange(monday, r)).length).toBe(1);
    expect(ranges[1].startMs).toBe(monday);
    expect(ranges[0].endMs).toBe(monday);
  });

  it("a week across the daylight-saving change is still contiguous and half-open", () => {
    const k = weekKey(Date.parse("2026-11-02T12:00:00.000Z"), TZ); // week containing Nov 1 DST end
    const r = weekRange(k, TZ);
    const next = weekRange(weekKey(r.endMs, TZ), TZ);
    expect(next.startMs).toBe(r.endMs);
  });

  it("the learning code never uses BETWEEN on timestamps", () => {
    expect(RANGE_SQL).toMatch(/>=\s*\$\d+\s+and\s+\w+\s*<\s*\$\d+/i);
    const dir = "src/lib/learning";
    const files = readdirSync(dir).filter((f) => statSync(path.join(dir, f)).isFile());
    for (const f of files) expect(readFileSync(path.join(dir, f), "utf8"), f).not.toMatch(/\bbetween\b\s+\$?\w+\s+and\b/i);
  });
});
