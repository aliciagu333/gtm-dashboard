// JOB-39: use a watermark of the last successful processing, not the scheduled timestamp, so
// a delayed run processes work once and never double-processes.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { enqueue, claimDueJobs, runJob, getJob } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-39 processes once from the watermark", () => {
  it("a completed job is not claimed again", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const { jobId } = await enqueue(db, { ws, kind: "nightly", payload: {}, runAfterMs: 0, maxAttempts: 1 });
    expect((await claimDueJobs(db, 1000)).length).toBe(1);
    await runJob(db, await getJob(db, jobId), async () => {}, { nowMs: 1000 });
    expect((await getJob(db, jobId)).status).toBe("done");
    expect((await claimDueJobs(db, 2000)).map((j) => j.id)).not.toContain(jobId);
  });
});
