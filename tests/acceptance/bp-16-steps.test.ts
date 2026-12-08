// BP-16 acceptance, post-merge (needs BP-07's sequences and sequence_steps; tests/ci-exclusions.json
// needsProvider): once real sequence steps exist, a booked meeting cancels every unsent step of the
// account's sequence, as it cancels the queued outbox rows today (GC-C3, D512).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, seedSequence } from "../support/booking-seed";
import { bookingEmail, DAY } from "../support/booking";
import { captureBookingEmails } from "@/lib/booking/capture";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("a booking cancels the unsent sequence steps (GC-C3)", () => {
  // @spec: prompts/BP-16-booking.md "GC-C3: a booked meeting stops the sequence."
  it("sent stays sent; approved and scheduled steps are cancelled with the reason meeting_booked", async () => {
    db = await openMemoryDb();
    const s = await seedSequence(db, { steps: 1 });
    const seq = (await db.raw.query<{ id: string }>("insert into sequences (workspace_id, account_id, version, status) values ($1, $2, 1, 'active') returning id", [s.ws, s.accountId])).rows[0].id;
    for (const [n, status] of [[1, "sent"], [2, "approved"], [3, "scheduled"]] as const) {
      await db.raw.query(
        "insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key) values ($1, $2, $3, $4, $5, 'email', $6, $7)",
        [s.ws, seq, s.personId, n, (n - 1) * 3, status, `bp16-step-${n}`],
      );
    }
    await captureBookingEmails(db, { ws: s.ws, messages: [bookingEmail({ tool: "calendly", kind: "new", uid: "steps-1", startMs: T0 + 3 * DAY, invitee: s.email, receivedMs: T0 })], nowMs: T0 });
    const steps = (await db.query<{ status: string; cancel_reason: string | null }>("select status, cancel_reason from sequence_steps where sequence_id = $1 order by step_no", [seq])).rows;
    expect(steps).toEqual([
      { status: "sent", cancel_reason: null },
      { status: "cancelled", cancel_reason: "meeting_booked" },
      { status: "cancelled", cancel_reason: "meeting_booked" },
    ]);
  });
});
