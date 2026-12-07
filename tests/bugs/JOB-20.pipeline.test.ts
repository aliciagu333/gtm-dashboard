// JOB-20 (re-test at BP-18): a rescheduled meeting is still scheduled activity, so the deal is not
// flagged as stalled.
import { describe, expect, it } from "vitest";
import { slipFlags } from "@/lib/pipeline/slip";
import { T0 } from "../support/drafting";

describe("JOB-20 a reschedule is activity", () => {
  it("a deal whose next meeting was rescheduled into the future has no flags", () => {
    const DAY = 86_400_000;
    const flags = slipFlags({
      deal: { nextStepDate: null, lastActivityMs: T0 - 20 * DAY, lastMeetingMs: T0 - 20 * DAY, nextMeetingMs: T0 + 3 * DAY, nextMeetingStatus: "rescheduled", closeDateChanges: 0 },
      thresholds: { noNextStepDays: 5, noMeetingDays: 10, closeDateMoves: 1 },
      nowMs: T0,
    });
    expect(flags).toEqual([]);
  });
});
