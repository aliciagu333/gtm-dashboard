// JOB-20 re-test (BP-18): a rescheduled meeting still counts as scheduled activity, so the deal
// shows no slip flag (F-S6-08 "scheduled meetings count as activity").
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, approverCtx, seedDeal, setCycle, DAY } from "../support/pipeline";
import { markBooked } from "@/lib/booking/actions";
import { loadBoard } from "@/lib/pipeline/board";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-20 on the pipeline", () => {
  // @spec: prompts/BP-18-pipeline-proof.md "JOB-20 (a rescheduled meeting still counts as scheduled activity)"
  it("a rescheduled upcoming meeting keeps a stale deal unflagged; once it is cancelled the flags return", async () => {
    db = await openMemoryDb();
    const d = await seedDeal(db);
    await setCycle(db, d.ws, "lt_1m");
    const b = await markBooked(db, approverCtx(d.ws), { accountId: d.accountId, local: "2027-01-20T10:00", zone: "UTC", nowMs: T0 + DAY });
    if (!b.ok) throw new Error(b.message);
    await db.raw.query("update meetings set status = 'rescheduled' where id = $1", [b.data!.meetingId]);
    expect((await loadBoard(db, d.ws, { nowMs: T0 + 20 * DAY })).deals[0].flags).toEqual([]);
    await db.raw.query("update meetings set status = 'cancelled' where id = $1", [b.data!.meetingId]);
    expect((await loadBoard(db, d.ws, { nowMs: T0 + 20 * DAY })).deals[0].flags.length).toBeGreaterThan(0);
  });
});
