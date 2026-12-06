// JOB-08 (re-tested here): a job killed mid-run (stale heartbeat) is reaped to a terminal
// "stuck" state with an owner card — never left running forever.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { enqueue, startRunning, reapStuckJobs, getJob } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-08 stuck jobs are reaped", () => {
  it("moves a long-running job with a stale heartbeat to stuck", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const start = Date.parse("2026-12-06T12:00:00.000Z");
    const { jobId } = await enqueue(db, { ws, kind: "send", payload: {}, runAfterMs: start, maxAttempts: 1 });
    await startRunning(db, jobId, start); // leader begins; heartbeat at `start`
    // 11 minutes later, still running, no heartbeat since.
    const reaped = await reapStuckJobs(db, { nowMs: start + 11 * 60_000, stuckAfterMs: 10 * 60_000 });
    expect(reaped).toBe(1);
    expect((await getJob(db, jobId)).status).toBe("stuck");
  });
});
