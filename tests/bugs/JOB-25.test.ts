// JOB-25 (BP-16): a booking from the prospect's company domain (a colleague) is matched to that
// account and stops its sequence; no match at all becomes an unmatched item.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { seedSequence } from "../support/approval";
import { bookingEmail, DAY } from "../support/booking";
import { captureBookingEmails } from "@/lib/booking/capture";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-25 matching", () => {
  it("same domain → matched and steps stopped; unknown domain → unmatched", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { domain: "tailspin.example.com" });
    const r = await captureBookingEmails(db, {
      ws: s.ws,
      messages: [
        bookingEmail({ tool: "cal_com", kind: "new", uid: "m1", startMs: T0 + DAY, invitee: "ops.lead@tailspin.example.com", receivedMs: T0 }),
        bookingEmail({ tool: "cal_com", kind: "new", uid: "m2", startMs: T0 + DAY, invitee: "nobody@unknown.example.org", receivedMs: T0 }),
      ],
      nowMs: T0,
    });
    expect(r.unmatched).toBe(1);
    const rows = (await db.query<{ external_id: string; account_id: string | null }>("select external_id, account_id from meetings order by external_id")).rows;
    expect(rows).toEqual([{ external_id: "m1", account_id: s.accountId }, { external_id: "m2", account_id: null }]);
    const steps = await db.query<{ status: string }>("select status from sequence_steps where sequence_id = $1", [s.sequenceId]);
    expect(steps.rows.every((x) => x.status === "cancelled")).toBe(true);
  });
});
