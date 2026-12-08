// JOB-29 (BP-16): a vendor changes its email layout. The .ics is read first and the text second;
// an unknown layout is stored as "unknown format", flagged, and never guessed.
import { describe, expect, it } from "vitest";
import { parseBookingEmail } from "@/lib/booking/parse";
import { bookingEmail } from "../support/booking";
import { T0 } from "../support/booking-seed";

describe("JOB-29 tolerant parser", () => {
  it("text-only with the known fields parses; text-only without them is unknown_format; extra .ics fields are ignored", () => {
    const base = { kind: "new" as const, uid: "j29", startMs: T0 + 86_400_000, invitee: "dana@acct.example.com", receivedMs: T0 };
    expect(parseBookingEmail(bookingEmail({ tool: "calendly", ...base, withIcs: false })).status).toBe("ok");
    expect(parseBookingEmail(bookingEmail({ tool: "calendly", ...base, withIcs: false, bodyText: "We updated how we email you." })).status).toBe("unknown_format");
    const extra = bookingEmail({ tool: "cal_com", ...base });
    extra.attachments![0].data = extra.attachments![0].data.replace("SUMMARY:", "X-NEW-VENDOR-FIELD:abc\r\nSUMMARY:");
    expect(parseBookingEmail(extra)).toMatchObject({ status: "ok", uid: "j29" });
  });
});
