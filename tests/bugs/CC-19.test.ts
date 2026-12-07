// CC-19 (re-tested here): no error swallowing. A job whose work throws is marked retrying,
// an alert/diagnostics event is recorded, and the error is not silently dropped.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db, allowResearchJobs } from "../support/db";
import { enqueue, runJob, getJob } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("CC-19 failures are recorded, never swallowed", () => {
  it("marks the job retrying and logs a diagnostics event on a thrown error", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    await allowResearchJobs(db, ws); // D360: research jobs need step 0
    const diagBefore = (await db.query<{ n: number }>("select count(*)::int as n from diagnostics")).rows[0].n;
    const { jobId } = await enqueue(db, { ws, kind: "research", payload: {}, runAfterMs: 0, maxAttempts: 2 });
    const out = await runJob(db, await getJob(db, jobId), async () => {
      throw new Error("gmail 500");
    }, { nowMs: 0 });
    expect(out.status).toBe("retrying");
    const after = await getJob(db, jobId);
    expect(after.lastError).toBeTruthy();
    const diagAfter = (await db.query<{ n: number }>("select count(*)::int as n from diagnostics")).rows[0].n;
    expect(diagAfter).toBe(diagBefore + 1);
  });
});
