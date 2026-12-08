// JOB-24 (BP-16): store the UTC instant plus the attendee's zone; render both correctly.
import { describe, expect, it } from "vitest";
import { parseBookingEmail } from "@/lib/booking/parse";
import { meetingTimes } from "@/lib/booking/time";
import { bookingEmail } from "../support/booking";
import { T0 } from "../support/booking-seed";

describe("JOB-24 time zones", () => {
  it("a TZID fixture gives the right instant and the attendee zone; display matches each zone", () => {
    const p = parseBookingEmail(bookingEmail({ tool: "cal_com", kind: "new", uid: "z1", startMs: 0, invitee: "x@a.example.com", receivedMs: T0, local: { tzid: "Europe/London", start: "20260715T150000", end: "20260715T153000" } }));
    expect(p).toMatchObject({ status: "ok", startsAtMs: Date.parse("2026-07-15T14:00:00Z"), zone: "Europe/London" });
    if (p.status !== "ok") return;
    const t = meetingTimes({ startsAtMs: p.startsAtMs, attendeeZone: p.zone!, founderZone: "America/Los_Angeles" });
    expect(t.founder).toBe("Wednesday 15 Jul, 7:00 am");
    expect(t.attendee).toBe("3:00 pm London time");
  });
});
