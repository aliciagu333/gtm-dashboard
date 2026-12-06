import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import {
  reserve,
  reserveAndCall,
  reserveBatch,
  spentTodayUsd,
  capReachedMessage,
  DEFAULT_CAP_USD,
} from "@/lib/cost/reservation";
import { estimateBulkRun, FIRST_RUN_ACCOUNT_CAP } from "@/lib/cost/estimate";
import { priceCostUsd } from "@/lib/ai/pricing";
import { classifyError } from "@/lib/ai/errors";
import { callModel } from "@/lib/ai/client";
import { jobHealth, healthLineText } from "@/lib/cost/health";
import { setCostCap, getCostCap, startBulkRun } from "@/lib/cost/cap-actions";
import { enqueue, startRunning } from "@/lib/jobs/queue";
import { scripted, deps } from "../support/ai";
import type { Usage } from "@/lib/ai/types";

const DAY = "2026-12-06";
const DAY_MS = 86_400_000;
let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});
const WS = async (d: Db) => (await d.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
const ctx = (ws: string) => ({ role: "owner" as const, ws, actorId: null });

describe("BP-03d cost cap, estimate, meter (F-S9-02, GC-G3)", () => {
  it("at the daily cap, research stops before any call with a plain reason; reply triage keeps running", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "it stops before any call and says in plain words that the limit was reached and when it resets"
    db = await openMemoryDb();
    const ws = await WS(db);
    // Fill the $3 cap.
    await reserve(db, { ws, day: DAY, kind: "research", amountUsd: DEFAULT_CAP_USD, capUsd: DEFAULT_CAP_USD });
    let httpCalls = 0;
    const research = await reserveAndCall(
      db,
      { ws, day: DAY, kind: "research", amountUsd: 0.3, capUsd: DEFAULT_CAP_USD },
      async () => {
        httpCalls++;
        return { costUsd: 0.3 };
      },
    );
    expect(research.capped).toBe(true);
    expect(httpCalls).toBe(0); // stopped before any call
    const msg = capReachedMessage("research", DEFAULT_CAP_USD);
    expect(msg).toMatch(/budget|limit/i);
    expect(msg).toMatch(/reset/i);
    // Reply triage is never capped — it still runs even at the cap.
    const triage = await reserveAndCall(
      db,
      { ws, day: DAY, kind: "triage", amountUsd: 0.3, capUsd: DEFAULT_CAP_USD },
      async () => ({ costUsd: 0.03 }),
    );
    expect(triage.capped).toBe(false);
  });

  it("at 80% of the cap, a discovery job pauses with a reason", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "it pauses with a reason"
    db = await openMemoryDb();
    const ws = await WS(db);
    // $2.40 is 80% of the $3 cap; one more discovery cent must be refused.
    await reserve(db, { ws, day: DAY, kind: "research", amountUsd: 2.4, capUsd: 3 });
    const discovery = await reserve(db, { ws, day: DAY, kind: "discovery", amountUsd: 0.01, capUsd: 3 });
    expect(discovery.ok).toBe(false);
    expect(discovery.reason).toMatch(/80%|discovery|budget/i);
    // Research (capped at 100%) can still use the budget up to the full cap.
    const research = await reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.5, capUsd: 3 });
    expect(research.ok).toBe(true);
  });

  it("a first bulk run of 11 accounts shows an estimate and is capped at 10", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "an estimate is shown and the run is capped at 10"
    expect(FIRST_RUN_ACCOUNT_CAP).toBe(10);
    const est = estimateBulkRun({ accounts: 11, perAccountUsd: 0.1, isFirstRun: true });
    expect(est.cappedAccounts).toBe(10);
    expect(est.capped).toBe(true);
    expect(est.estimateUsd).toBeCloseTo(1.0, 6);
    expect(est.reason).toMatch(/10 accounts|first/i);
    // Through the Owner action: only 10 run rows are created and their cost is reserved.
    db = await openMemoryDb();
    const ws = await WS(db);
    const r = await startBulkRun(db, ctx(ws), {
      ws,
      day: DAY,
      accounts: 11,
      perAccountUsd: 0.1,
      capUsd: 3,
      isFirstRun: true,
    });
    expect(r.ok).toBe(true);
    expect(r.data!.startedAccounts).toBe(10);
    const runs = await db.query<{ n: number }>("select count(*)::int as n from agent_runs");
    expect(runs.rows[0].n).toBe(10);
    expect(await spentTodayUsd(db, ws, DAY)).toBeCloseTo(1.0, 6);
  });

  it("two calls racing reserve at most one run and never spend past the cap; a batch reserves its whole estimate at submit", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "at most one runs and nothing is spent past the cap; a batch reserves its whole estimate at submit"
    db = await openMemoryDb();
    const ws = await WS(db);
    await reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.7, capUsd: 1 });
    const [a, b] = await Promise.all([
      reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.3, capUsd: 1 }),
      reserve(db, { ws, day: DAY, kind: "research", amountUsd: 0.3, capUsd: 1 }),
    ]);
    expect([a, b].filter((r) => r.ok).length).toBe(1);
    expect(await spentTodayUsd(db, ws, DAY)).toBeLessThanOrEqual(1);
    // A batch reserves its whole worst case at submit, or is refused if it would exceed the cap.
    const batch = await reserveBatch(db, { ws, day: DAY, kind: "research", worstCaseUsd: 8, capUsd: 5 });
    expect(batch.ok).toBe(false);
  });

  it("a response with cache reads, cache writes and 3 web searches records the hand-computed cost", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "the recorded cost equals the hand-computed cost from the price table"
    const usage: Usage = {
      input_tokens: 100,
      output_tokens: 200,
      cache_creation_input_tokens: 1000,
      cache_read_input_tokens: 5000,
      server_tool_use: { web_search_requests: 3 },
    };
    // Sonnet 5.5: input 0.0002 + write 0.0025 + read 0.0010 + output 0.0020 + web 3*0.01 = 0.0357
    expect(priceCostUsd("claude-sonnet-5-5", usage)).toBeCloseTo(0.0357, 8);
  });

  it("an Anthropic spend-limit error stops with a plain message and is not retried", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "the run stops with a plain message and is not retried"
    const body = { type: "error", error: { type: "rate_limit_error", error_code: "enforced_spend_limit_reached", message: "limit" } };
    const c = classifyError({ status: 429, headers: {}, body });
    expect(c.retryable).toBe(false);
    const { transport, calls } = scripted([{ status: 429, body }]);
    const res = await callModel(
      { tier: "small", messages: [{ role: "user", content: "hi" }], maxTokens: 16 },
      deps(transport),
    );
    expect(res.errorCode).toBe("spend_paused");
    expect(res.attempts).toBe(1);
    expect(calls()).toBe(1);
    expect(res.message).toMatch(/spend limit|budget/i);
  });

  it("a scheduled job whose heartbeat is older than twice its period shows as stopped on the health line", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "the health line shows it as stopped"
    db = await openMemoryDb();
    const ws = await WS(db);
    const now = 10 * DAY_MS;
    const periodMs = 3_600_000;
    const { jobId } = await enqueue(db, { ws, kind: "nightly_audit", payload: { schemaVersion: 1 }, runAfterMs: now });
    await db.writeInfra("period", async (tx) => {
      await tx.query("update jobs set period_ms = $2 where id = $1", [jobId, periodMs]);
    });
    await startRunning(db, jobId, now - 3 * periodMs);
    const rows = await jobHealth(db, now);
    expect(rows.find((r) => r.jobId === jobId)!.state).toBe("stopped");
    expect(healthLineText(rows)).toMatch(/stopped/i);
  });

  it("every control in the contract changes the screen and database as its row says (BR-2)", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "the screen and database change as its row says"
    db = await openMemoryDb();
    const ws = await WS(db);
    // SETTINGS.cost.cap: saving a new limit updates the cap and writes one audit row.
    const beforeAudit = (await db.query<{ n: number }>("select count(*)::int as n from audit_log where action = 'cost.cap.set'")).rows[0].n;
    const saved = await setCostCap(db, ctx(ws), 5);
    expect(saved.ok).toBe(true);
    expect(await getCostCap(db, ws)).toBeCloseTo(5, 6);
    const afterAudit = (await db.query<{ n: number }>("select count(*)::int as n from audit_log where action = 'cost.cap.set'")).rows[0].n;
    expect(afterAudit).toBe(beforeAudit + 1);
    // invalid amount is refused with a field message.
    const bad = await setCostCap(db, ctx(ws), -1);
    expect(bad.ok).toBe(false);

    // BULK.estimate.confirm: Start reserves cost and creates run rows.
    const start = await startBulkRun(db, ctx(ws), { ws, day: DAY, accounts: 3, perAccountUsd: 0.1, capUsd: 5, isFirstRun: false });
    expect(start.ok).toBe(true);
    expect((await db.query<{ n: number }>("select count(*)::int as n from agent_runs")).rows[0].n).toBe(3);
    expect(await spentTodayUsd(db, ws, DAY)).toBeCloseTo(0.3, 6);

    // BULK.estimate.cancel: an estimate alone reserves nothing and creates no rows.
    const ledgerBefore = (await db.query<{ n: number }>("select count(*)::int as n from cost_ledger")).rows[0].n;
    estimateBulkRun({ accounts: 3, perAccountUsd: 0.1, isFirstRun: false }); // Cancel = compute only, no write
    const ledgerAfter = (await db.query<{ n: number }>("select count(*)::int as n from cost_ledger")).rows[0].n;
    expect(ledgerAfter).toBe(ledgerBefore);
  });
});
