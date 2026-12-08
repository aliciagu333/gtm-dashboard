// JOB-43 re-test for BP-11 (home BP-03d): the manual path's daily "Any replies to these?" job
// writes a heartbeat, so if it silently stops running the health line shows it stopped and the
// watchdog records an alert (it never dies quietly while copied emails wait).
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { wsOf, T0, DAY } from "../support/outreach";
import { healthLine, runWatchdog } from "@/lib/jobs/health";
import { runManualReplyCheckJob, MANUAL_REPLY_CHECK_PERIOD_MS } from "@/lib/manual/jobs";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-43 the manual reply-check job has a heartbeat", () => {
  it("beats when it runs; stopped past 2x its period, with one alert", async () => {
    db = await openMemoryDb();
    const ws = await wsOf(db);
    expect(MANUAL_REPLY_CHECK_PERIOD_MS).toBeLessThanOrEqual(DAY);
    await runManualReplyCheckJob(db, { ws, nowMs: T0 });
    const item = (ms: number) => healthLine(db!, ws, ms).then((h) => h.find((x) => x.kind === "manual_reply_check"));
    expect((await item(T0 + 1000))?.state).toBe("ok");
    expect((await item(T0 + 2 * MANUAL_REPLY_CHECK_PERIOD_MS + 1))?.state).toBe("stopped");
    expect((await runWatchdog(db, ws, { nowMs: T0 + 2 * MANUAL_REPLY_CHECK_PERIOD_MS + 1 })).alerts).toBe(1);
  });
});
