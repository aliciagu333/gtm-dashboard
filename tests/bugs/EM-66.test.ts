// EM-66 (BP-16): times in copy come in the recipient's zone with the zone named. A London recipient
// and a Los Angeles founder: the slot line shows London time with a zone label, never a bare time.
import { describe, expect, it } from "vitest";
import { slotLine } from "@/lib/booking/time";

describe("EM-66 slot lines name the recipient's zone", () => {
  it("London recipient: London time with the zone named", () => {
    const at = Date.parse("2026-12-15T15:00:00Z");
    expect(slotLine(at, "Europe/London")).toBe("Tuesday 3:00 pm London time");
    expect(slotLine(at, "America/New_York")).toBe("Tuesday 10:00 am New York time");
    expect(slotLine(at, "Europe/London")).not.toMatch(/^Tuesday \d{1,2}:\d{2} (am|pm)$/);
  });
});
