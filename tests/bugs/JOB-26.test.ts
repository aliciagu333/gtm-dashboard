// JOB-26 (BP-16): host notification emails turned off. No test-booking email within 10 minutes:
// setup shows the fix steps, the tracker stays amber, and the "Booked" button still works.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, wsOf } from "../support/booking-seed";
import { testBookingStatus, BOOKING_FIX_STEPS } from "@/lib/booking/actions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-26 booking emails never arrive", () => {
  it("timed out after 10 minutes: fix steps for each tool, amber, Booked offered", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    const st = await testBookingStatus(db, ws, { startedAtMs: T0, nowMs: T0 + 11 * 60_000 });
    expect(st).toMatchObject({ state: "timed_out", tracker: "amber", offerBookedButton: true });
    expect(Object.keys(BOOKING_FIX_STEPS).sort()).toEqual(["cal_com", "calendly", "other"]);
    for (const steps of Object.values(BOOKING_FIX_STEPS)) expect((steps as string[]).length).toBeGreaterThan(0);
  });
});
