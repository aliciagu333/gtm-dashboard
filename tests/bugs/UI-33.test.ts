// UI-33 (home BP-12b, also BP-15): send times are shown in the recipient's zone with a zone
// label, the same text whatever the browser's own zone (the e2e run in Asia/Tokyo checks for no
// hydration error, tests/e2e/bp-12b-sending.spec.ts).
//   @/lib/schedule/window  formatSendTime(ms, zone) -> e.g. "Tue 08:00 London time"
import { describe, it, expect } from "vitest";
import { at } from "../support/sched";
import { formatSendTime } from "@/lib/schedule/window";

describe("UI-33 recipient-zone labels", () => {
  it("London 08:00 shows as 08:00 with London named; Los Angeles 08:00 likewise", () => {
    const l = formatSendTime(at("Europe/London", 2026, 12, 8, 8), "Europe/London");
    expect(l).toMatch(/08:00/);
    expect(l).toMatch(/London/);
    const la = formatSendTime(at("America/Los_Angeles", 2026, 12, 8, 8), "America/Los_Angeles");
    expect(la).toMatch(/08:00/);
    expect(la).toMatch(/Los Angeles/);
  });
});
