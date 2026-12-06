// JOB-45: on a laptop time-zone change, scheduled steps are recomputed so none falls outside
// 08:00-18:00 recipient-local time.
import { describe, expect, it } from "vitest";
import { detectTimeZoneChange, recomputeSchedules, localHourInZone } from "@/lib/jobs/schedule";

const DAY = 86_400_000;

describe("JOB-45 time-zone change recomputes schedules", () => {
  it("detects a change", () => {
    expect(detectTimeZoneChange("America/Los_Angeles", "America/Los_Angeles")).toBe(false);
    expect(detectTimeZoneChange("America/Los_Angeles", "Asia/Tokyo")).toBe(true);
  });

  it("recomputed instants all land inside recipient working hours", () => {
    const now = Date.parse("2026-12-06T12:00:00.000Z");
    const jobs = [
      { id: "1", runAfterMs: now + DAY },
      { id: "2", runAfterMs: now + 2 * DAY + 3600_000 * 5 },
      { id: "3", runAfterMs: now + 4 * DAY },
    ];
    const out = recomputeSchedules(jobs, { fromZone: "America/Los_Angeles", toZone: "Asia/Tokyo", nowMs: now });
    for (const j of out) {
      const hour = localHourInZone(j.runAfterMs, "Asia/Tokyo");
      expect(hour).toBeGreaterThanOrEqual(8);
      expect(hour).toBeLessThan(18);
    }
  });
});
