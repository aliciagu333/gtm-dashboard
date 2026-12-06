// BP-03d acceptance tests: cost estimate, daily cap per founder, cost meter, first-run limit.
// Expected values come from the prompt and the pricing page read 2026-12-06, never from the code.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { T0, ZONE, MIN, wsId, capTo, fixedTransport, errorTransport, message, ledgerTotal } from "../support/cost";
import { callModelWithBudget } from "@/lib/cost/guarded";
import { reserve, settle, budgetStatus, gateDueJob, DEFAULT_CAP_USD } from "@/lib/cost/reservation";
import { costFromUsage } from "@/lib/cost/prices";
import { estimateBulkRun, FIRST_RUN_LIMIT } from "@/lib/cost/estimate";
import { startBulkRun } from "@/lib/cost/actions";
import { submitBatch, recordDryRun } from "@/lib/cost/batch";
import { beat, healthLine } from "@/lib/jobs/health";
import { enqueue, getJob } from "@/lib/jobs/queue";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

const owner = (ws: string) => ({ role: "owner" as const, ws, actorId: null });
const ok = message("claude-haiku-5-5", { input_tokens: 10, output_tokens: 5 });

/** Spend `usd` today through the real reserve/settle path. */
async function spend(d: Db, ws: string, usd: number) {
  const r = await reserve(d, { ws, kind: "research", usd, nowMs: T0, zone: ZONE });
  if (!r.ok) throw new Error(r.message);
  await settle(d, r.ledgerId, usd);
}

describe("BP-03d cost cap, estimate and meter", () => {
  it("the default daily cap is $3 per founder", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "Default daily cap $3"
    db = await openMemoryDb();
    const ws = await wsId(db);
    expect(DEFAULT_CAP_USD).toBe(3);
    expect((await budgetStatus(db, ws, { nowMs: T0, zone: ZONE })).capUsd).toBe(3);
  });

  it("at the cap research stops before any call and says why and when it resets; reply triage still runs", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "Given the daily cap reached When research is requested Then it stops before any call"
    db = await openMemoryDb();
    const ws = await wsId(db);
    await spend(db, ws, 3);
    const t = fixedTransport(ok);
    const research = await callModelWithBudget(
      { tier: "small", messages: [{ role: "user", content: "research acme" }], maxTokens: 50 },
      { transport: t.transport, nowMs: () => T0, sleep: async () => {}, db, ws, kind: "research", zone: ZONE },
    );
    expect(t.calls()).toBe(0);
    expect(research.outcome).toBe("error");
    expect(research.errorCode).toBe("cost_cap");
    expect(research.message).toMatch(/daily limit/i);
    expect(research.message).toMatch(/resets/i);
    expect(research.message).not.toMatch(/error|exception|cost_cap/i);
    const triage = await callModelWithBudget(
      { tier: "small", messages: [{ role: "user", content: "triage this reply" }], maxTokens: 50 },
      { transport: t.transport, nowMs: () => T0, sleep: async () => {}, db, ws, kind: "triage", zone: ZONE },
    );
    expect(triage.outcome).toBe("ok");
    expect(t.calls()).toBe(1);
  });

  it("the cap resets at the founder's local midnight", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "says in plain words that the limit was reached and when it resets"
    db = await openMemoryDb();
    const ws = await wsId(db);
    await spend(db, ws, 3);
    const st = await budgetStatus(db, ws, { nowMs: T0, zone: ZONE });
    expect(st.researchPaused).toBe(true);
    expect(st.resetsAtMs).toBe(Date.parse("2026-12-08T00:00:00Z"));
    const next = await budgetStatus(db, ws, { nowMs: Date.parse("2026-12-08T00:00:01Z"), zone: ZONE });
    expect(next.spentUsd).toBe(0);
    expect(next.researchPaused).toBe(false);
  });

  it("at 80% of the cap a due discovery job pauses with a reason; research still runs", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "Given 80% of the cap When a discovery job is due Then it pauses with a reason"
    db = await openMemoryDb();
    const ws = await wsId(db);
    await spend(db, ws, 2.4);
    const { jobId } = await enqueue(db, { ws, kind: "discovery", payload: { schemaVersion: 1, d: 1 }, runAfterMs: T0 });
    const verdict = await gateDueJob(db, await getJob(db, jobId), { nowMs: T0, zone: ZONE });
    expect(verdict.run).toBe(false);
    const job = await getJob(db, jobId);
    expect(job.status).toBe("paused");
    expect(job.lastError).toMatch(/80%/);
    const t = fixedTransport(ok);
    const r = await callModelWithBudget(
      { tier: "small", messages: [{ role: "user", content: "research" }], maxTokens: 50 },
      { transport: t.transport, nowMs: () => T0, sleep: async () => {}, db, ws, kind: "research", zone: ZONE },
    );
    expect(r.outcome).toBe("ok");
  });

  it("a first bulk run of 11 accounts shows an estimate and is capped at 10", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "Given a first bulk run of 11 accounts When requested Then an estimate is shown and the run is capped at 10"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const est = estimateBulkRun({ accounts: 11, firstRun: true });
    expect(FIRST_RUN_LIMIT).toBe(10);
    expect(est.requested).toBe(11);
    expect(est.accepted).toBe(10);
    expect(est.usd).toBeGreaterThan(0);
    expect(est.cappedReason).toMatch(/first bulk run/i);
    const accounts = Array.from({ length: 11 }, (_, i) => `acct_${i}`);
    const r = await startBulkRun(db, owner(ws), { accounts, nowMs: T0, zone: ZONE });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.accepted).toBe(10);
    const run = (await db.query<{ requested_count: number; accepted_count: number }>("select requested_count, accepted_count from bulk_runs")).rows;
    expect(run).toEqual([{ requested_count: 11, accepted_count: 10 }]);
    expect((await db.query<{ n: number }>("select count(*)::int as n from batch_items")).rows[0].n).toBe(10);
    // a second bulk run is not a first run any more
    expect(estimateBulkRun({ accounts: 11, firstRun: false }).accepted).toBe(11);
  });

  it("two calls racing for the last of the budget: at most one runs, nothing past the cap", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "Given two calls that each need more than the remaining budget reserving at the same moment Then at most one runs"
    db = await openMemoryDb();
    const ws = await wsId(db);
    await capTo(db, ws, 1);
    await spend(db, ws, 0.5);
    // Opus 5.5: 15,000 output tokens = $0.30; two of them need $0.60 > $0.50 left.
    const t = fixedTransport(message("claude-opus-5-5", { input_tokens: 0, output_tokens: 15_000 }), { delayTicks: 5 });
    const call = () =>
      callModelWithBudget(
        { tier: "large", messages: [{ role: "user", content: "x" }], maxTokens: 15_000 },
        { transport: t.transport, nowMs: () => T0, sleep: async () => {}, db: db!, ws, kind: "research", zone: ZONE },
      );
    const [a, b] = await Promise.all([call(), call()]);
    expect(t.calls()).toBeLessThanOrEqual(1);
    expect([a.outcome, b.outcome].filter((o) => o === "ok")).toHaveLength(1);
    expect(await ledgerTotal(db, ws)).toBeLessThanOrEqual(1);

    // Both need more than what is left: neither runs.
    const big = () =>
      callModelWithBudget(
        { tier: "large", messages: [{ role: "user", content: "x" }], maxTokens: 30_000 },
        { transport: t.transport, nowMs: () => T0, sleep: async () => {}, db: db!, ws, kind: "research", zone: ZONE },
      );
    const before = t.calls();
    await Promise.all([big(), big()]);
    expect(t.calls()).toBe(before);
    expect(await ledgerTotal(db, ws)).toBeLessThanOrEqual(1);
  });

  it("a batch reserves its whole estimate at submit", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "a batch reserves its whole estimate at submit (AI-21, AI-22)"
    db = await openMemoryDb();
    const ws = await wsId(db);
    await recordDryRun(db, { ws, shapeKey: "acc", nowMs: T0 });
    const r = await submitBatch(db, {
      ws, kind: "research", shapeKey: "acc", nowMs: T0, zone: ZONE,
      items: [{ accountRef: "a", worstUsd: 0.7 }, { accountRef: "b", worstUsd: 0.8 }],
      send: async () => "batch_acc",
    });
    expect(r.ok).toBe(true);
    expect(await ledgerTotal(db, ws)).toBeCloseTo(1.5, 6);
  });

  it("a response with cache reads, cache writes and 3 web searches records the hand-computed cost", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "Given a fixture response with cache reads, cache writes and 3 web searches Then the recorded cost equals the hand-computed cost"
    db = await openMemoryDb();
    const ws = await wsId(db);
    // Sonnet 5.5: 100 x $2 + 1000 x $2.50 + 5000 x $0.10 + 200 x $10 = $0.0052; + 3 x $0.01 = $0.0352
    const usage = {
      input_tokens: 100,
      cache_creation_input_tokens: 1000,
      cache_read_input_tokens: 5000,
      output_tokens: 200,
      server_tool_use: { web_search_requests: 3 },
    };
    expect(costFromUsage("claude-sonnet-5-5", usage).usd).toBeCloseTo(0.0352, 10);
    const t = fixedTransport(message("claude-sonnet-5-5", usage));
    const r = await callModelWithBudget(
      { tier: "mid", messages: [{ role: "user", content: "search acme" }], maxTokens: 500, webSearches: 3 },
      { transport: t.transport, nowMs: () => T0, sleep: async () => {}, db, ws, kind: "research", zone: ZONE },
    );
    expect(r.costUsd).toBeCloseTo(0.0352, 10);
    const row = (await db.query<{ status: string; settled_usd: string; price_version: string }>(
      "select status, settled_usd, price_version from cost_ledger",
    )).rows;
    expect(row).toHaveLength(1);
    expect(row[0].status).toBe("settled");
    expect(Number(row[0].settled_usd)).toBeCloseTo(0.0352, 6);
    expect(row[0].price_version).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("an Anthropic spend-limit error stops the run with a plain message and is not retried", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "Given an Anthropic spend-limit error Then the run stops with a plain message and is not retried"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const t = errorTransport(429, {
      type: "error",
      error: { type: "rate_limit_error", message: "You have reached your API usage limits: x", details: { error_code: "enforced_spend_limit_reached" } },
    });
    const r = await callModelWithBudget(
      { tier: "small", messages: [{ role: "user", content: "x" }], maxTokens: 50 },
      { transport: t.transport, nowMs: () => T0, sleep: async () => {}, db, ws, kind: "research", zone: ZONE },
    );
    expect(t.calls()).toBe(1);
    expect(r.attempts).toBe(1);
    expect(r.errorCode).toBe("spend_limit");
    expect(r.message).toMatch(/Anthropic spend limit/);
    expect(r.message).toMatch(/Console/);
    expect(await ledgerTotal(db, ws)).toBe(0);
  });

  it("a scheduled job whose heartbeat is older than twice its period shows as stopped", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "Given a scheduled job whose heartbeat is older than twice its period Then the health line shows it as stopped"
    db = await openMemoryDb();
    const ws = await wsId(db);
    await beat(db, { ws, kind: "reply_check", periodMs: 5 * MIN, nowMs: T0 });
    const line = await healthLine(db, ws, T0 + 11 * MIN);
    expect(line).toHaveLength(1);
    expect(line[0].state).toBe("stopped");
    expect(line[0].label).toMatch(/stopped/i);
  });

  it("lowering the cap mid-run refuses the next call; reservations already made stand", async () => {
    // @spec: prompts/BP-03d-cost-cap-meter.md "a cap lowered mid-run"
    db = await openMemoryDb();
    const ws = await wsId(db);
    const held = await reserve(db, { ws, kind: "research", usd: 1, nowMs: T0, zone: ZONE });
    expect(held.ok).toBe(true);
    await capTo(db, ws, 1);
    const next = await reserve(db, { ws, kind: "research", usd: 0.01, nowMs: T0, zone: ZONE });
    expect(next.ok).toBe(false);
    if (held.ok) await settle(db, held.ledgerId, 0.4);
    expect(await ledgerTotal(db, ws)).toBeCloseTo(0.4, 6);
  });
});
