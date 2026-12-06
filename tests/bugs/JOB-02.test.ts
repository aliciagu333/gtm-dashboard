// JOB-02 (re-tested here): replaying a completed job is a no-op — its handler never runs again.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { enqueue, runJob, getJob } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-02 replay of a finished job does nothing", () => {
  it("does not run the handler for an already-done job", async () => {
    db = await openMemoryDb();
    const ws = (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
    const { jobId } = await enqueue(db, { ws, kind: "send", payload: {}, runAfterMs: 0, maxAttempts: 1 });
    let runs = 0;
    const handler = async () => {
      runs++;
    };
    await runJob(db, await getJob(db, jobId), handler, { nowMs: 0 });
    const replay = await runJob(db, await getJob(db, jobId), handler, { nowMs: 0 });
    expect(runs).toBe(1);
    expect(replay.status).toBe("done");
    expect(replay.ran).toBe(false);
  });
});
