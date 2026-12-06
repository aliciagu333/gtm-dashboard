// JOB-01 (re-tested here): a retry must not rerun a side effect. The queue persists each
// step, so a retried job runs its effect exactly once.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { enqueue, runJob, getJob } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-01 retry does not rerun side effects", () => {
  it("runs the effect once across a post-effect failure and a retry", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const { jobId } = await enqueue(db, { ws, kind: "send", payload: {}, runAfterMs: 0, maxAttempts: 2 });
    let effects = 0;
    const handler = async (ctx: { job: { attempts: number }; step: <T>(n: string, f: () => Promise<T>) => Promise<{ applied: boolean; result: T | null }> }) => {
      await ctx.step("effect", async () => {
        effects++;
      });
      if (ctx.job.attempts === 0) throw new Error("post-effect failure");
    };
    await runJob(db, await getJob(db, jobId), handler, { nowMs: 0 });
    await runJob(db, await getJob(db, jobId), handler, { nowMs: 0 });
    expect(effects).toBe(1);
  });
});
