// JOB-43: a silently dead scheduled job must turn red. Every scheduled job has a period and
// writes a heartbeat; the health line marks a job "stopped" when its last heartbeat is older
// than twice its period. A thrown job error is recorded once as a masked diagnostic, never
// swallowed.
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { jobHealth, healthLineText, HEARTBEAT_STALE_MULTIPLIER } from "@/lib/cost/health";
import { enqueue, startRunning, runJob, getJob } from "@/lib/jobs/queue";

const DAY_MS = 86_400_000;
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const WS = async (d: Db) => (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;

describe("JOB-43 heartbeat health line", () => {
  it("marks a scheduled job stopped when its heartbeat is older than twice its period", async () => {
    expect(HEARTBEAT_STALE_MULTIPLIER).toBe(2);
    db = await openMemoryDb();
    const ws = await WS(db);
    const now = 10 * DAY_MS;
    const { jobId } = await enqueue(db, { ws, kind: "nightly_audit", payload: { schemaVersion: 1 }, runAfterMs: now });
    // It is a scheduled job with a 1-hour period; heartbeat was 3 hours ago (> 2x the period).
    const periodMs = 3_600_000;
    await db.writeInfra("set-period", async (tx) => {
      await tx.query("update jobs set period_ms = $2 where id = $1", [jobId, periodMs]);
    });
    await startRunning(db, jobId, now - 3 * periodMs);

    const rows = await jobHealth(db, now);
    const row = rows.find((r) => r.jobId === jobId);
    expect(row).toBeTruthy();
    expect(row!.state).toBe("stopped");
    expect(healthLineText(rows)).toMatch(/stopped/i);
  });

  it("a job heartbeating within its period is healthy", async () => {
    db = await openMemoryDb();
    const ws = await WS(db);
    const now = 10 * DAY_MS;
    const periodMs = 3_600_000;
    const { jobId } = await enqueue(db, { ws, kind: "nightly_audit", payload: { schemaVersion: 1 }, runAfterMs: now });
    await db.writeInfra("set-period", async (tx) => {
      await tx.query("update jobs set period_ms = $2 where id = $1", [jobId, periodMs]);
    });
    await startRunning(db, jobId, now - periodMs); // one period ago, still within 2x
    const row = (await jobHealth(db, now)).find((r) => r.jobId === jobId);
    expect(row!.state).toBe("ok");
    expect(healthLineText(await jobHealth(db, now))).toMatch(/all .*running|healthy|up to date/i);
  });

  it("a thrown job error is recorded once as a masked diagnostic, not swallowed", async () => {
    db = await openMemoryDb();
    const ws = await WS(db);
    const now = 10 * DAY_MS;
    const { jobId } = await enqueue(db, { ws, kind: "research", payload: { schemaVersion: 1 }, runAfterMs: now });
    const job = await getJob(db, jobId);
    await runJob(db, job, async () => {
      throw new Error("research crashed");
    }, { nowMs: now });
    const diag = await db.query<{ n: number }>(
      "select count(*)::int as n from diagnostics where code = 'job_failed'",
    );
    expect(diag.rows[0].n).toBe(1);
  });
});
