// JOB-23 (BP-16): a forged booking email (look-alike domain, or no DKIM pass for the tool's own
// domain in Gmail's Authentication-Results) never creates a meeting.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { seedSequence } from "../support/approval";
import { bookingEmail, DAY } from "../support/booking";
import { captureBookingEmails } from "@/lib/booking/capture";
import { parseBookingEmail } from "@/lib/booking/parse";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-23 forged booking emails", () => {
  it("the DKIM line removed, or a look-alike domain: rejected, no meeting", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const base = { kind: "new" as const, uid: "x", startMs: T0 + DAY, invitee: "dana@acct.example.com", receivedMs: T0 };
    const good = bookingEmail({ tool: "calendly", ...base });
    expect(parseBookingEmail(good).status).toBe("ok");
    const stripped = structuredClone(good);
    delete stripped.headers["authentication-results"];
    const spoofedHeader = structuredClone(good);
    spoofedHeader.headers["x-authentication-results"] = good.headers["authentication-results"];
    delete spoofedHeader.headers["authentication-results"];
    const lookalike = bookingEmail({ tool: "calendly", ...base, fromDomain: "calendly-mail.example.com" });
    for (const m of [stripped, spoofedHeader, lookalike]) expect(parseBookingEmail(m).status).toBe("rejected");
    await captureBookingEmails(db, { ws: s.ws, messages: [stripped, spoofedHeader, lookalike], nowMs: T0 });
    expect((await db.query("select * from meetings")).rows).toEqual([]);
  });
});
