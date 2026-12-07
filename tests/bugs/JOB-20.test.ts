// JOB-20 (BP-16): a reschedule arriving as "new" before "cancelled" ends Booked/rescheduled at the
// new time, never cancelled; any meeting state stops the sequence.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { seedSequence } from "../support/approval";
import { bookingEmail, MIN, DAY } from "../support/booking";
import { captureBookingEmails } from "@/lib/booking/capture";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-20 reschedule is not a cancel", () => {
  it("new booking first, cancellation second: one live meeting at the new time", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db);
    const email = (await db.query<{ email: string }>("select email from people where id = $1", [s.personId])).rows[0].email;
    const OLD = T0 + 3 * DAY;
    const NEW = T0 + 4 * DAY;
    await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "calendly", kind: "new", uid: "o", startMs: OLD, invitee: email, receivedMs: T0 })], nowMs: T0 });
    await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "calendly", kind: "new", uid: "n", startMs: NEW, invitee: email, receivedMs: T0 + 5 * MIN })], nowMs: T0 + 5 * MIN });
    await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "calendly", kind: "cancelled", uid: "o", startMs: OLD, invitee: email, receivedMs: T0 + 6 * MIN })], nowMs: T0 + 6 * MIN });
    await captureBookingEmails(db, { ws: s.ws, messages: [], nowMs: T0 + 30 * MIN });
    const live = (await db.query<{ starts_ms: number; status: string }>("select (extract(epoch from starts_at) * 1000)::bigint as starts_ms, status from meetings where status <> 'cancelled'")).rows;
    expect(live).toHaveLength(1);
    expect(Number(live[0].starts_ms)).toBe(NEW);
    const steps = await db.query<{ status: string }>("select status from sequence_steps where sequence_id = $1", [s.sequenceId]);
    expect(steps.rows.every((x) => x.status === "cancelled")).toBe(true);
  });
});
