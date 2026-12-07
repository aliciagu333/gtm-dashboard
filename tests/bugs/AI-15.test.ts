// AI-15: a 429 from the founder's own Anthropic spend limit (`enforced_spend_limit_reached`, no
// retry-after) is a stop, not a retry: 0 retries, the local agent queue pauses, and the founder
// sees a plain "paused: your Anthropic spend limit" banner (budget status).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db, allowResearchJobs } from "../support/db";
import { T0, ZONE, wsId, errorTransport } from "../support/cost";
import { classifyError } from "@/lib/ai/errors";
import { callModelWithBudget } from "@/lib/cost/guarded";
import { budgetStatus } from "@/lib/cost/reservation";
import { enqueue, getJob } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const SPEND_429 = {
  type: "error",
  error: {
    type: "rate_limit_error",
    message: "You have reached your API usage limits: please raise your spend limit.",
    details: { error_code: "enforced_spend_limit_reached" },
  },
  request_id: "req_spend",
};

describe("AI-15 spend-limit 429 is a stop, never a retry", () => {
  it("classifies the 429 with enforced_spend_limit_reached as non-retryable spend_limit", () => {
    const c = classifyError({ status: 429, headers: {}, body: SPEND_429 });
    expect(c.kind).toBe("spend_limit");
    expect(c.retryable).toBe(false);
    expect(c.message).toMatch(/spend limit/i);
  });

  it("makes exactly one call, pauses research jobs and shows the spend-limit banner", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await allowResearchJobs(db, ws); // D360: research jobs need step 0
    const { jobId } = await enqueue(db, { ws, kind: "research", payload: { schemaVersion: 1, a: 1 }, runAfterMs: T0 });
    const t = errorTransport(429, SPEND_429);
    const r = await callModelWithBudget(
      { tier: "small", messages: [{ role: "user", content: "research acme" }], maxTokens: 100 },
      { transport: t.transport, nowMs: () => T0, sleep: async () => {}, db, ws, kind: "research", zone: ZONE },
    );
    expect(t.calls()).toBe(1);
    expect(r.outcome).toBe("error");
    expect(r.errorCode).toBe("spend_limit");
    const st = await budgetStatus(db, ws, { nowMs: T0, zone: ZONE });
    expect(st.spendPaused).toBe(true);
    expect(st.message).toMatch(/paused: your anthropic spend limit/i);
    expect((await getJob(db, jobId)).status).toBe("paused");
  });
});
