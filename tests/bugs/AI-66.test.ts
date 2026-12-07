// AI-66: a job retry re-runs no side effect. Each step is persisted by (job, step); a crash
// after a step means the retry skips that step — 0 extra calls, no duplicate rows.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db, allowResearchJobs } from "../support/db";
import { enqueue, runJob, getJob } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("AI-66 steps are not re-run on retry", () => {
  it("runs a billed step once across a crash and a retry", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    await allowResearchJobs(db, ws); // D360: research jobs need step 0
    const { jobId } = await enqueue(db, { ws, kind: "research", payload: {}, runAfterMs: 0, maxAttempts: 2 });
    let aiCalls = 0;

    const handler = async (ctx: { job: { attempts: number }; step: <T>(n: string, f: () => Promise<T>) => Promise<{ applied: boolean; result: T | null }> }) => {
      await ctx.step("ai-call", async () => {
        aiCalls++;
      });
      if (ctx.job.attempts === 0) throw new Error("crash after the model call");
    };

    await runJob(db, await getJob(db, jobId), handler, { nowMs: 0 });
    await runJob(db, await getJob(db, jobId), handler, { nowMs: 0 });
    expect(aiCalls).toBe(1);
  });
});
