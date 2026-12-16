// EM-56 (BP-13): spam-rate thresholds live in one constants object with source comments: the
// product pauses at 0.1% and halts the domain at 0.3% (GC-E2), never only at Google's 0.3%.
import { describe, expect, it } from "vitest";
import { HEALTH_THRESHOLDS } from "@/lib/health/guard";

describe("EM-56 health threshold constants", () => {
  it("match GUARDRAILS_CODE GC-E1/GC-E2 and the prompt (D470)", () => {
    expect(HEALTH_THRESHOLDS).toMatchObject({
      bounceAlertPct: 1,
      bouncePausePct: 2,
      bounceWindowDays: 7,
      bounceMinSends: 50,
      complaintPausePct: 0.1,
      complaintHaltPct: 0.3,
      complaintWindowDays: 30,
      complaintMinSends: 100,
      lowVolumeSpamLike7d: 2,
      optOutAlertPct: 5,
      optOutMinSends: 100,
    });
  });
});
