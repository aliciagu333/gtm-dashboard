import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db, allowResearchJobs } from "../support/db";
import { enqueue, runJob, getJob, reevaluateOverdue } from "@/lib/jobs/queue";
import { recomputeSchedulesInDb, detectTimeZoneChange, localHourInZone } from "@/lib/jobs/schedule";
import { openQuestion, expireQuestions, SendDefaultError } from "@/lib/jobs/questions";
import { startRun, linkOutput } from "@/lib/ai/runlog";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const WS = async (d: Db) => (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
const DAY = 86_400_000;
const nowMs = 1_765_000_000_000; // a fixed instant

describe("BP-03a a retried job never repeats a side effect (AI-66, JOB-01 re-test)", () => {
  it("the fact is not duplicated when a job's first attempt wrote it then crashed", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "the fact is not duplicated"
    db = await openMemoryDb();
    const ws = await WS(db);
    await allowResearchJobs(db, ws); // D360: research jobs need step 0
    const { runId } = await startRun(db, { ws, jobType: "researcher", model: "claude-haiku-5-5", promptVersion: "r-v1" });
    const { jobId } = await enqueue(db, { ws, kind: "research", payload: { runId }, runAfterMs: nowMs, maxAttempts: 2 });

    const handler = async (ctx: { job: { attempts: number }; step: <T>(name: string, fn: () => Promise<T>) => Promise<{ applied: boolean; result: T | null }> }) => {
      await ctx.step("save-fact", () => linkOutput(db!, { ws, runId, kind: "fact" }));
      if (ctx.job.attempts === 0) throw new Error("crash after the fact was written");
    };

    const first = await runJob(db, await getJob(db, jobId), handler, { nowMs });
    expect(first.status).toBe("retrying");
    const second = await runJob(db, await getJob(db, jobId), handler, { nowMs });
    expect(second.status).toBe("done");

    const facts = await db.query<{ n: number }>("select count(*)::int as n from agent_outputs where kind = 'fact'");
    expect(facts.rows[0].n).toBe(1);
  });
});

describe("BP-03a overdue jobs are re-evaluated on open (JOB-44)", () => {
  it("a job whose time passed while the laptop slept is re-evaluated before running", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "the job is re-evaluated before running"
    db = await openMemoryDb();
    const ws = await WS(db);
    // Due at 3am local, two days ago — the laptop was asleep.
    const overdue = nowMs - 2 * DAY;
    const { jobId } = await enqueue(db, { ws, kind: "send_followup", payload: {}, runAfterMs: overdue, maxAttempts: 1 });

    const { reevaluated } = await reevaluateOverdue(db, { nowMs, zone: "America/Los_Angeles" });
    expect(reevaluated.map((j) => j.id)).toContain(jobId);

    const after = await getJob(db, jobId);
    expect(after.status).toBe("queued"); // re-evaluated, not blindly run
    expect(after.runAfterMs).toBeGreaterThan(overdue); // rescheduled into the next working window
    const hour = localHourInZone(after.runAfterMs, "America/Los_Angeles");
    expect(hour).toBeGreaterThanOrEqual(8);
    expect(hour).toBeLessThan(18);
  });
});

describe("BP-03a time-zone change recomputes schedules (JOB-45)", () => {
  it("scheduled jobs are recomputed when the laptop time zone changes", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "scheduled jobs are recomputed"
    db = await openMemoryDb();
    const ws = await WS(db);
    await enqueue(db, { ws, kind: "send_followup", payload: { n: 1 }, runAfterMs: nowMs + 3 * DAY, maxAttempts: 1 });
    await enqueue(db, { ws, kind: "send_followup", payload: { n: 2 }, runAfterMs: nowMs + 5 * DAY, maxAttempts: 1 });

    expect(detectTimeZoneChange("America/Los_Angeles", "Asia/Tokyo")).toBe(true);
    const changed = await recomputeSchedulesInDb(db, { fromZone: "America/Los_Angeles", toZone: "Asia/Tokyo", nowMs });
    expect(changed).toBe(2);

    const jobs = await db.query<{ run_after: string }>("select run_after from jobs order by created_at");
    for (const j of jobs.rows) {
      const hour = localHourInZone(Date.parse(j.run_after), "Asia/Tokyo");
      expect(hour).toBeGreaterThanOrEqual(8);
      expect(hour).toBeLessThan(18);
    }
  });
});

describe("BP-03a agent questions expire to a safe default (agent_questions)", () => {
  it("an expired question applies its safe default and it is never a send", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "its safe default applies and it is never"
    db = await openMemoryDb();
    const ws = await WS(db);
    const { id } = await openQuestion(db, {
      ws,
      question: "Is Dana the right contact?",
      options: [
        { id: "yes", label: "Yes" },
        { id: "no", label: "No, skip" },
      ],
      safeDefault: "no",
      expiresAtMs: nowMs - 1,
    });
    const { expired } = await expireQuestions(db, nowMs);
    expect(expired).toBe(1);
    const q = (await db.query<{ status: string; answer: string }>("select status, answer from agent_questions where id = $1", [id])).rows[0];
    expect(q.status).toBe("expired");
    expect(q.answer).toBe("no");
  });

  it("a question whose safe default is a send is refused (never send)", async () => {
    // @spec: prompts/BP-03a-ai-key-model-client-jobs.md "its safe default applies and it is never"
    db = await openMemoryDb();
    const ws = await WS(db);
    await expect(
      openQuestion(db, { ws, question: "Send now?", options: [{ id: "send", label: "Send" }], safeDefault: "send", expiresAtMs: nowMs + 1000 }),
    ).rejects.toBeInstanceOf(SendDefaultError);
  });
});
