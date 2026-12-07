// JOB-43: silent job death shows. Every scheduled job writes a heartbeat; when a heartbeat is
// older than 2x its period the health line shows it as stopped and the watchdog records one
// alert (a masked diagnostics row) — once per episode. A thrown job error records one masked
// error event. (In-app health line is the notification until BP-23 adds email-to-self, D301.)
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db, allowResearchJobs } from "../support/db";
import { T0, MIN, wsId } from "../support/cost";
import { beat, healthLine, runWatchdog } from "@/lib/jobs/health";
import { enqueue, getJob, runJob } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const alerts = async (d: Db) =>
  (await d.query<{ n: number }>("select count(*)::int as n from diagnostics where code = 'job_stopped'")).rows[0].n;

describe("JOB-43 stale heartbeats turn the health line red", () => {
  it("ok within the period, stalled past it, stopped past 2x", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await beat(db, { ws, kind: "reply_check", periodMs: 5 * MIN, nowMs: T0 });
    const at = async (ms: number) => (await healthLine(db!, ws, ms)).find((h) => h.kind === "reply_check")!.state;
    expect(await at(T0 + 3 * MIN)).toBe("ok");
    expect(await at(T0 + 7 * MIN)).toBe("stalled");
    expect(await at(T0 + 10 * MIN)).toBe("stalled");
    expect(await at(T0 + 10 * MIN + 1)).toBe("stopped");
  });

  it("the watchdog writes one alert per stopped episode, and a new beat clears it", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await beat(db, { ws, kind: "nightly_verify", periodMs: 60 * MIN, nowMs: T0 });
    expect((await runWatchdog(db, ws, { nowMs: T0 + 30 * MIN })).alerts).toBe(0);
    expect((await runWatchdog(db, ws, { nowMs: T0 + 121 * MIN })).alerts).toBe(1);
    expect((await runWatchdog(db, ws, { nowMs: T0 + 180 * MIN })).alerts).toBe(0);
    expect(await alerts(db)).toBe(1);
    await beat(db, { ws, kind: "nightly_verify", periodMs: 60 * MIN, nowMs: T0 + 200 * MIN });
    expect((await healthLine(db, ws, T0 + 201 * MIN))[0].state).toBe("ok");
    expect((await runWatchdog(db, ws, { nowMs: T0 + 400 * MIN })).alerts).toBe(1);
    expect(await alerts(db)).toBe(2);
  });

  it("the alert row is masked: no email address or key in it", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await beat(db, { ws, kind: "send_to dana@acme.com", periodMs: MIN, nowMs: T0 });
    await runWatchdog(db, ws, { nowMs: T0 + 3 * MIN });
    const rows = await db.query<{ context: unknown }>("select context from diagnostics where code = 'job_stopped'");
    expect(JSON.stringify(rows.rows)).not.toContain("dana@acme.com");
  });

  it("a thrown job error records exactly one masked error event", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await allowResearchJobs(db, ws); // D360: research jobs need step 0
    const { jobId } = await enqueue(db, { ws, kind: "research", payload: { schemaVersion: 1, n: 43 }, runAfterMs: T0 });
    await runJob(db, await getJob(db, jobId), async () => { throw new Error("boom for dana@acme.com"); }, { nowMs: T0 });
    const rows = await db.query<{ context: unknown }>("select context from diagnostics where code = 'job_failed'");
    expect(rows.rows).toHaveLength(1);
    expect(JSON.stringify(rows.rows)).not.toContain("dana@acme.com");
  });
});
