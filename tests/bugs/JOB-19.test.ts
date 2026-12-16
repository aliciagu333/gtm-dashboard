// JOB-19 (BP-09): approval makes no external call. Approving 1,200 steps makes 0 Gmail and 0
// model calls, and the job queue holds at most one job per step (BP-12b schedules them).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0 } from "../support/drafting";
import { approverCtx, seedSequence, count } from "../support/approval";
import { approveSequence } from "@/lib/approval/approve";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("JOB-19 approval is local only", () => {
  it("120 accounts x 10 steps approved: no fetch, no sends, at most one job per step", async () => {
    db = await openMemoryDb();
    const seqs = [];
    for (let i = 0; i < 120; i++) seqs.push(await seedSequence(db, { steps: 10, domain: `j${i}.example.com` }));
    const realFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      throw new Error("approval must not call out");
    }) as typeof fetch;
    try {
      for (const s of seqs) {
        const r = await approveSequence(db, approverCtx(s.ws), { sequenceId: s.sequenceId, version: 1, nowMs: T0 });
        expect(r.ok).toBe(true);
      }
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(calls).toBe(0);
    expect(await count(db, "select * from sequence_steps where status = 'approved'")).toBe(1200);
    expect(await count(db, "select * from sends")).toBe(0);
    expect(await count(db, "select * from jobs")).toBeLessThanOrEqual(1200);
    expect(await count(db, "select * from agent_runs")).toBe(0);
  }, 120_000);
});
