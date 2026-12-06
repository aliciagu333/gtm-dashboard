// JOB-44: jobs run only in the leader tab; on open, an overdue job is re-evaluated (window
// recomputed) before running — never blindly executed.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { enqueue, reevaluateOverdue, getJob } from "@/lib/jobs/queue";
import { localHourInZone } from "@/lib/jobs/schedule";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const DAY = 86_400_000;

describe("JOB-44 overdue jobs are re-evaluated on open", () => {
  it("reschedules an overdue job into the next working window instead of running it", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const now = Date.parse("2026-12-06T12:00:00.000Z");
    const overdue = now - 3 * DAY;
    const { jobId } = await enqueue(db, { ws, kind: "send_followup", payload: {}, runAfterMs: overdue, maxAttempts: 1 });
    const { reevaluated } = await reevaluateOverdue(db, { nowMs: now, zone: "America/Los_Angeles" });
    expect(reevaluated.map((j) => j.id)).toContain(jobId);
    const after = await getJob(db, jobId);
    expect(after.status).toBe("queued");
    expect(after.runAfterMs).toBeGreaterThanOrEqual(now);
    const hour = localHourInZone(after.runAfterMs, "America/Los_Angeles");
    expect(hour).toBeGreaterThanOrEqual(8);
    expect(hour).toBeLessThan(18);
  });
});
