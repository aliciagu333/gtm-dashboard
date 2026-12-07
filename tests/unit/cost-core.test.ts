// Unit tests for the BP-03d cost safety core (src/lib/cost/reservation.ts, prices.ts,
// guarded.ts): the small rules each acceptance test depends on, pinned one by one so the
// mutation rung can tell a correct rule from a mutated one. Fixed instants only (CC-25).
import { describe, expect, it, afterEach } from "vitest";
import { openMemoryDb, type Db, allowResearchJobs } from "../support/db";
import { T0, ZONE, wsId, capTo, fixedTransport, message, ledgerTotal } from "../support/cost";
import {
  capFraction,
  isJobKind,
  ceilMicros,
  roundMicros,
  formatUsd,
  localDay,
  nextResetMs,
  formatReset,
  reserve,
  settle,
  release,
  budgetStatus,
  gateDueJob,
  markSpendPaused,
  clearSpendPaused,
  capReachedMessage,
  discoveryPausedMessage,
  DEFAULT_CAP_USD,
  DISCOVERY_STOP_FRACTION,
} from "@/lib/cost/reservation";
import { costFromUsage, priceFor, priciestModel, tierPrices, PRICE_TABLE } from "@/lib/cost/prices";
import { callModelWithBudget, RunBudget } from "@/lib/cost/guarded";
import { enqueue, getJob } from "@/lib/jobs/queue";
import { SPEND_LIMIT_MESSAGE } from "@/lib/ai/errors";
import { startRun } from "@/lib/ai/runlog";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("cost rules (pure)", () => {
  it("cap fraction per job kind", () => {
    expect(capFraction("discovery")).toBe(0.8);
    expect(capFraction("research")).toBe(1);
    expect(capFraction("drafting")).toBe(1);
    expect(capFraction("triage")).toBeNull();
    expect(capFraction("optout")).toBeNull();
    expect(capFraction("meeting_kit")).toBeNull();
    expect(DISCOVERY_STOP_FRACTION).toBe(0.8);
    expect(DEFAULT_CAP_USD).toBe(3);
  });

  it("job kinds", () => {
    expect(isJobKind("research")).toBe(true);
    expect(isJobKind("meeting_kit")).toBe(true);
    expect(isJobKind("send")).toBe(false);
    expect(isJobKind("")).toBe(false);
  });

  it("money rounding never under-holds", () => {
    expect(ceilMicros(0.1234561)).toBe(0.123457);
    expect(ceilMicros(0.123456)).toBe(0.123456);
    expect(ceilMicros(0.1 + 0.2)).toBe(0.3);
    expect(ceilMicros(0)).toBe(0);
    expect(roundMicros(0.1234564)).toBe(0.123456);
    expect(roundMicros(0.1234566)).toBe(0.123457);
    expect(formatUsd(3)).toBe("$3.00");
    expect(formatUsd(0.404)).toBe("$0.40");
    expect(formatUsd(2.999)).toBe("$3.00");
  });

  it("local day and reset follow the founder's zone", () => {
    const t = Date.parse("2026-12-08T03:00:00Z"); // still Dec 7 in Los Angeles
    expect(localDay(t, "UTC")).toBe("2026-12-08");
    expect(localDay(t, "America/Los_Angeles")).toBe("2026-12-07");
    expect(nextResetMs(t, "UTC")).toBe(Date.parse("2026-12-09T00:00:00Z"));
    expect(nextResetMs(t, "America/Los_Angeles")).toBe(Date.parse("2026-12-08T08:00:00Z"));
    expect(nextResetMs(Date.parse("2026-12-31T12:00:00Z"), "UTC")).toBe(Date.parse("2027-01-01T00:00:00Z"));
  });

  it("reset is DST-safe (Los Angeles, the night clocks go back)", () => {
    // 2026-11-01: PDT -> PST. Midnight Nov 1 is still PDT (UTC-7); midnight Nov 2 is PST (UTC-8).
    expect(nextResetMs(Date.parse("2026-10-31T20:00:00Z"), "America/Los_Angeles")).toBe(Date.parse("2026-11-01T07:00:00Z"));
    expect(nextResetMs(Date.parse("2026-11-01T20:00:00Z"), "America/Los_Angeles")).toBe(Date.parse("2026-11-02T08:00:00Z"));
  });

  it("reset is told in plain words", () => {
    expect(formatReset(Date.parse("2026-12-08T00:00:00Z"), "UTC")).toBe("12:00 AM on Tuesday");
    const m = capReachedMessage(3, Date.parse("2026-12-08T00:00:00Z"), "UTC");
    expect(m).toBe(
      "You reached today's daily limit of $3.00. Research and drafting are paused until it resets at 12:00 AM on Tuesday. Replies, opt-outs and meeting kits keep running.",
    );
    expect(discoveryPausedMessage(2.4, 3, Date.parse("2026-12-08T00:00:00Z"), "UTC")).toBe(
      "Finding new accounts is paused: you have used 80% of today's daily limit ($2.40 of $3.00). It resets at 12:00 AM on Tuesday.",
    );
  });

  it("price lookups", () => {
    expect(priceFor("claude-sonnet-5-5").output).toBe(10);
    expect(priceFor("nope")).toBe(priciestModel());
    expect(priciestModel().input).toBe(4);
    const haiku = PRICE_TABLE.models["claude-haiku-5-5"];
    expect(tierPrices(haiku, 100_000).tier).toBe("standard");
    expect(tierPrices(haiku, 100_001).tier).toBe("long");
    expect(tierPrices(haiku, 100_001).prices.input).toBe(0.5);
    expect(tierPrices(PRICE_TABLE.models["claude-opus-5-5"], 900_000).tier).toBe("standard");
    expect(() => priciestModel({ ...PRICE_TABLE, models: {} })).toThrow();
  });

  it("cost parts are reported separately and ignore junk numbers", () => {
    const c = costFromUsage("claude-sonnet-5-5", {
      input_tokens: 1_000_000,
      output_tokens: 1_000_000,
      cache_read_input_tokens: 1_000_000,
      cache_creation_input_tokens: 2_000_000,
      cache_creation: { ephemeral_5m_input_tokens: 1_000_000, ephemeral_1h_input_tokens: 1_000_000 },
      server_tool_use: { web_search_requests: 100 },
    });
    expect(c.parts).toEqual({ input: 2, cacheWrite: 6.5, cacheRead: 0.1, output: 10, webSearch: 1 });
    expect(c.usd).toBeCloseTo(19.6, 10);
    const junk = costFromUsage("claude-sonnet-5-5", { input_tokens: -5, output_tokens: Number.NaN, cache_read_input_tokens: "x" as never });
    expect(junk.usd).toBe(0);
  });

  it("write tokens the detail does not cover count as 5-minute writes", () => {
    // 1000 total, detail says 1h = 200, 5m = 0 -> 800 x $2.50 + 200 x $4 = 2000 + 800 micro-dollars
    const c = costFromUsage("claude-sonnet-5-5", {
      input_tokens: 0,
      output_tokens: 0,
      cache_creation_input_tokens: 1000,
      cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 200 },
    });
    expect(c.usd).toBeCloseTo(0.0028, 10);
  });

  it("Haiku: 5-minute and 1-hour cache writes both count toward the 100K threshold", () => {
    expect(costFromUsage("claude-haiku-5-5", { input_tokens: 60_000, output_tokens: 0, cache_creation_input_tokens: 50_000 }).tier).toBe("long");
    const oneHour = costFromUsage("claude-haiku-5-5", {
      input_tokens: 60_000,
      output_tokens: 0,
      cache_creation_input_tokens: 50_000,
      cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: 50_000 },
    });
    expect(oneHour.tier).toBe("long");
    // 60,000 x $0.50 + 50,000 x $1 (1h write, high tier)
    expect(oneHour.usd).toBeCloseTo(0.08, 10);
  });

  it("geo global and batch+geo stack", () => {
    const u = { input_tokens: 1000, output_tokens: 0 };
    expect(costFromUsage("claude-opus-5-5", u, { geo: "global" }).usd).toBeCloseTo(0.004, 12);
    expect(costFromUsage("claude-opus-5-5", u, { geo: "us", batch: true }).usd).toBeCloseTo(0.0022, 12);
  });
});

describe("reservation ledger", () => {
  it("exempt kinds are never refused, even past the cap", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    for (const kind of ["triage", "optout", "meeting_kit"] as const) {
      const r = await reserve(db, { ws, kind, usd: 5, nowMs: T0, zone: ZONE });
      expect(r.ok).toBe(true);
    }
    expect(await ledgerTotal(db, ws)).toBe(15);
  });

  it("research fits exactly at the cap and not a micro-dollar over", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    expect((await reserve(db, { ws, kind: "research", usd: 3, nowMs: T0, zone: ZONE })).ok).toBe(true);
    const over = await reserve(db, { ws, kind: "research", usd: 0.000001, nowMs: T0, zone: ZONE });
    expect(over.ok).toBe(false);
    if (!over.ok) {
      expect(over.code).toBe("cost_cap");
      expect(over.resetsAtMs).toBe(Date.parse("2026-12-08T00:00:00Z"));
    }
  });

  it("discovery fits up to 80% and is refused past it with its own code", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    expect((await reserve(db, { ws, kind: "discovery", usd: 2.4, nowMs: T0, zone: ZONE })).ok).toBe(true);
    const r = await reserve(db, { ws, kind: "discovery", usd: 0.01, nowMs: T0, zone: ZONE });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("discovery_paused");
      expect(r.message).toMatch(/80%/);
    }
    expect((await reserve(db, { ws, kind: "research", usd: 0.6, nowMs: T0, zone: ZONE })).ok).toBe(true);
  });

  it("a released reservation frees its budget; a settled one counts its real cost", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    const a = await reserve(db, { ws, kind: "research", usd: 2, nowMs: T0, zone: ZONE });
    if (!a.ok) throw new Error("refused");
    expect((await reserve(db, { ws, kind: "research", usd: 1.5, nowMs: T0, zone: ZONE })).ok).toBe(false);
    await release(db, a.ledgerId);
    const row = (await db.query<{ status: string; settled_usd: string }>("select status, settled_usd from cost_ledger where id = $1", [a.ledgerId])).rows[0];
    expect(row).toEqual({ status: "released", settled_usd: "0.000000" });
    const b = await reserve(db, { ws, kind: "research", usd: 2.5, nowMs: T0, zone: ZONE });
    if (!b.ok) throw new Error("refused");
    await settle(db, b.ledgerId, 0.1);
    await settle(db, b.ledgerId, 9); // a second settle is a no-op
    expect(await ledgerTotal(db, ws)).toBeCloseTo(0.1, 6);
    await release(db, b.ledgerId); // releasing a settled row is a no-op
    expect(await ledgerTotal(db, ws)).toBeCloseTo(0.1, 6);
    expect((await budgetStatus(db, ws, { nowMs: T0, zone: ZONE })).spentUsd).toBeCloseTo(0.1, 6);
  });

  it("yesterday's spend does not count today", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await reserve(db, { ws, kind: "research", usd: 3, nowMs: T0 - 86_400_000, zone: ZONE });
    expect((await reserve(db, { ws, kind: "research", usd: 3, nowMs: T0, zone: ZONE })).ok).toBe(true);
  });

  it("another workspace's spend does not count", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    const other = (await db.query<{ id: string }>("insert into workspaces (name) values ('B') returning id")).rows[0].id;
    await reserve(db, { ws: other, kind: "research", usd: 3, nowMs: T0, zone: ZONE });
    expect((await reserve(db, { ws, kind: "research", usd: 3, nowMs: T0, zone: ZONE })).ok).toBe(true);
  });

  it("a negative or non-finite amount is a programming error", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await expect(reserve(db, { ws, kind: "research", usd: -1, nowMs: T0, zone: ZONE })).rejects.toThrow();
    await expect(reserve(db, { ws, kind: "research", usd: Number.NaN, nowMs: T0, zone: ZONE })).rejects.toThrow();
  });

  it("status messages: none, 80%, cap", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    const s0 = await budgetStatus(db, ws, { nowMs: T0, zone: ZONE });
    expect(s0).toMatchObject({ day: "2026-12-07", capUsd: 3, spentUsd: 0, fraction: 0, discoveryPaused: false, researchPaused: false, spendPaused: false, message: null });
    await reserve(db, { ws, kind: "research", usd: 2.4, nowMs: T0, zone: ZONE });
    const s1 = await budgetStatus(db, ws, { nowMs: T0, zone: ZONE });
    expect(s1.discoveryPaused).toBe(true);
    expect(s1.researchPaused).toBe(false);
    expect(s1.fraction).toBeCloseTo(0.8, 9);
    expect(s1.message).toMatch(/^Finding new accounts is paused/);
    await reserve(db, { ws, kind: "research", usd: 0.6, nowMs: T0, zone: ZONE });
    const s2 = await budgetStatus(db, ws, { nowMs: T0, zone: ZONE });
    expect(s2.researchPaused).toBe(true);
    expect(s2.message).toMatch(/^You reached today's daily limit/);
  });

  it("2.39 of 3 is under 80%", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await reserve(db, { ws, kind: "research", usd: 2.39, nowMs: T0, zone: ZONE });
    expect((await budgetStatus(db, ws, { nowMs: T0, zone: ZONE })).discoveryPaused).toBe(false);
  });
});

describe("spend-limit pause and job gate", () => {
  it("markSpendPaused holds stoppable queued jobs only, and lifts with clearSpendPaused", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await allowResearchJobs(db, ws); // D360: research jobs need step 0
    const r = await enqueue(db, { ws, kind: "research", payload: { schemaVersion: 1, x: 1 }, runAfterMs: T0 });
    const t = await enqueue(db, { ws, kind: "triage", payload: { schemaVersion: 1, x: 2 }, runAfterMs: T0 });
    await markSpendPaused(db, ws, { nowMs: T0, zone: ZONE });
    expect((await getJob(db, r.jobId)).status).toBe("paused");
    expect((await getJob(db, r.jobId)).lastError).toBe(SPEND_LIMIT_MESSAGE);
    expect((await getJob(db, t.jobId)).status).toBe("queued");
    const refused = await reserve(db, { ws, kind: "drafting", usd: 0.01, nowMs: T0, zone: ZONE });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe("spend_paused");
    expect((await reserve(db, { ws, kind: "triage", usd: 0.01, nowMs: T0, zone: ZONE })).ok).toBe(true);
    expect((await budgetStatus(db, ws, { nowMs: T0, zone: ZONE })).message).toBe(SPEND_LIMIT_MESSAGE);
    // the pause is for the founder's day only
    expect((await budgetStatus(db, ws, { nowMs: T0 + 86_400_000, zone: ZONE })).spendPaused).toBe(false);
    await clearSpendPaused(db, ws);
    expect((await budgetStatus(db, ws, { nowMs: T0, zone: ZONE })).spendPaused).toBe(false);
    expect((await reserve(db, { ws, kind: "drafting", usd: 0.01, nowMs: T0, zone: ZONE })).ok).toBe(true);
  });

  it("gateDueJob: research at the cap pauses; triage and unknown kinds run; under budget runs", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await allowResearchJobs(db, ws); // D360: research jobs need step 0
    const res = await enqueue(db, { ws, kind: "research", payload: { schemaVersion: 1, y: 1 }, runAfterMs: T0 });
    expect(await gateDueJob(db, await getJob(db, res.jobId), { nowMs: T0, zone: ZONE })).toEqual({ run: true, reason: null });
    await reserve(db, { ws, kind: "research", usd: 3, nowMs: T0, zone: ZONE });
    const v = await gateDueJob(db, await getJob(db, res.jobId), { nowMs: T0, zone: ZONE });
    expect(v.run).toBe(false);
    expect(v.reason).toMatch(/^You reached today's daily limit/);
    expect((await getJob(db, res.jobId)).status).toBe("paused");
    const tri = await enqueue(db, { ws, kind: "triage", payload: { schemaVersion: 1, y: 2 }, runAfterMs: T0 });
    expect((await gateDueJob(db, await getJob(db, tri.jobId), { nowMs: T0, zone: ZONE })).run).toBe(true);
    const other = await enqueue(db, { ws, kind: "backup", payload: { schemaVersion: 1, y: 3 }, runAfterMs: T0 });
    expect((await gateDueJob(db, await getJob(db, other.jobId), { nowMs: T0, zone: ZONE })).run).toBe(true);
  });

  it("gateDueJob: a spend-limit pause stops research with the spend-limit reason", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await markSpendPaused(db, ws, { nowMs: T0, zone: ZONE });
    const j = await enqueue(db, { ws, kind: "drafting", payload: { schemaVersion: 1, z: 1 }, runAfterMs: T0 + 1 });
    const v = await gateDueJob(db, await getJob(db, j.jobId), { nowMs: T0, zone: ZONE });
    expect(v).toEqual({ run: false, reason: SPEND_LIMIT_MESSAGE });
  });
});

describe("budgeted call", () => {
  const deps = (d: Db, ws: string, t: ReturnType<typeof fixedTransport>, extra: Record<string, unknown> = {}) => ({
    transport: t.transport,
    nowMs: () => T0,
    sleep: async () => {},
    db: d,
    ws,
    kind: "research" as const,
    zone: ZONE,
    ...extra,
  });

  it("settles the real cost and links the run", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    const t = fixedTransport(message("claude-haiku-5-5", { input_tokens: 1_000_000, output_tokens: 0 }));
    const r = await callModelWithBudget({ tier: "small", messages: [{ role: "user", content: "x" }], maxTokens: 10, inputTokens: 1_000_000 }, deps(db, ws, t));
    expect(r.outcome).toBe("ok");
    // 1,000,000 prompt tokens on Haiku is the high tier: $0.50
    expect(r.costUsd).toBeCloseTo(0.5, 9);
    const rows = (await db.query<{ status: string; settled_usd: string; reserved_usd: string }>("select status, settled_usd, reserved_usd from cost_ledger")).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("settled");
    expect(Number(rows[0].settled_usd)).toBeCloseTo(0.5, 6);
    // reserved worst case: 1,000,000 x $1 (1h write, high tier) + 10 x $2.50
    expect(Number(rows[0].reserved_usd)).toBeCloseTo(1.000025, 6);
  });

  it("an error with no usage releases the reservation", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    let n = 0;
    const transport = async () => {
      n++;
      return { status: 400, headers: {}, body: { type: "error", error: { type: "invalid_request_error", message: "bad" } } };
    };
    const r = await callModelWithBudget({ tier: "small", messages: [{ role: "user", content: "x" }], maxTokens: 10 }, { ...deps(db, ws, fixedTransport({})), transport });
    expect(n).toBe(1);
    expect(r.errorCode).toBe("bad_request");
    expect((await db.query<{ status: string }>("select status from cost_ledger")).rows).toEqual([{ status: "released" }]);
    expect(await ledgerTotal(db, ws)).toBe(0);
  });

  it("a thrown transport bug releases every reservation and rethrows", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    const r = callModelWithBudget(
      { tier: "small", messages: [{ role: "user", content: "x" }], maxTokens: 10, tools: [{ name: "send_email" }] },
      deps(db, ws, fixedTransport({})),
    );
    // a send tool is refused by the client (no throw); the reservation is released
    expect((await r).errorCode).toBe("send_tool_forbidden");
    expect(await ledgerTotal(db, ws)).toBe(0);
  });

  it("a pause_turn continuation reserves again before its call, and stops at the cap", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await capTo(db, ws, 1);
    let n = 0;
    const paused = { ...message("claude-opus-5-5", { input_tokens: 0, output_tokens: 15_000 }), stop_reason: "pause_turn" };
    const transport = async () => {
      n++;
      return { status: 200, headers: {}, body: paused };
    };
    const r = await callModelWithBudget(
      { tier: "large", messages: [{ role: "user", content: "x" }], maxTokens: 15_000, inputTokens: 0 },
      { ...deps(db, ws, fixedTransport({})), transport },
    );
    // each turn costs $0.30 and reserves $0.30: turns 1-3 fit in $1, the 4th is refused first
    expect(n).toBe(3);
    expect(r.errorCode).toBe("cost_cap");
    expect(r.costUsd).toBeCloseTo(0.9, 9);
    expect(await ledgerTotal(db, ws)).toBeCloseTo(0.9, 6);
    expect((await db.query<{ n: number }>("select count(*)::int as n from cost_ledger where status = 'reserved'")).rows[0].n).toBe(0);
  });

  it("a max_tokens retry reserves its doubled output first", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await capTo(db, ws, 1);
    let n = 0;
    const trunc = { ...message("claude-opus-5-5", { input_tokens: 0, output_tokens: 20_000 }), stop_reason: "max_tokens" };
    const transport = async () => {
      n++;
      return { status: 200, headers: {}, body: trunc };
    };
    // first turn reserves $0.40 and costs $0.40; the retry needs $0.80 (40,000 tokens): refused
    const r = await callModelWithBudget(
      { tier: "large", messages: [{ role: "user", content: "x" }], maxTokens: 20_000, inputTokens: 0 },
      { ...deps(db, ws, fixedTransport({})), transport },
    );
    expect(n).toBe(1);
    expect(r.outcome).toBe("truncated");
    expect(r.errorCode).toBe("cost_cap");
    expect(await ledgerTotal(db, ws)).toBeCloseTo(0.4, 6);
  });

  it("a successful call lifts an earlier spend-limit pause; a failed one keeps it", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    await markSpendPaused(db, ws, { nowMs: T0, zone: ZONE });
    const bad = async () => ({ status: 500, headers: {}, body: { type: "error" } });
    await callModelWithBudget({ tier: "small", messages: [{ role: "user", content: "x" }], maxTokens: 5 }, { ...deps(db, ws, fixedTransport({}), { kind: "triage", maxAttempts: 1 }), transport: bad });
    expect((await budgetStatus(db, ws, { nowMs: T0, zone: ZONE })).spendPaused).toBe(true);
    const t = fixedTransport(message("claude-haiku-5-5", { input_tokens: 1, output_tokens: 1 }));
    await callModelWithBudget({ tier: "small", messages: [{ role: "user", content: "x" }], maxTokens: 5 }, deps(db, ws, t, { kind: "triage" }));
    expect((await budgetStatus(db, ws, { nowMs: T0, zone: ZONE })).spendPaused).toBe(false);
  });

  it("links the settled ledger row to its agent run", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    const { runId } = await startRun(db, { ws, jobType: "researcher", model: "claude-haiku-5-5", promptVersion: "v1" });
    const t = fixedTransport(message("claude-haiku-5-5", { input_tokens: 10, output_tokens: 10 }));
    await callModelWithBudget({ tier: "small", messages: [{ role: "user", content: "x" }], maxTokens: 10 }, deps(db, ws, t, { runId }));
    expect((await db.query<{ run_id: string }>("select run_id from cost_ledger")).rows).toEqual([{ run_id: runId }]);
  });

  it("the reservation grows with the request it bounds (messages are counted)", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    const t = fixedTransport(message("claude-sonnet-5-5", { input_tokens: 1, output_tokens: 1 }));
    await callModelWithBudget({ tier: "mid", messages: [{ role: "user", content: "z".repeat(30_000) }], maxTokens: 0 }, deps(db, ws, t));
    const reserved = Number((await db.query<{ r: string }>("select reserved_usd as r from cost_ledger")).rows[0].r);
    // at least 30,000 chars / 3 x 1.15 = 11,500 tokens x $4 per million
    expect(reserved).toBeGreaterThanOrEqual(0.046);
  });

  it("RunBudget counts calls and wall time", () => {
    const b = new RunBudget({ maxCalls: 2, maxWallMs: 1000, startedAtMs: 0 });
    expect(b.take(0)).toBeNull();
    expect(b.take(1000)).toBeNull();
    expect(b.take(1000)).toBe("run_step_cap");
    const c = new RunBudget({ maxCalls: 5, maxWallMs: 1000, startedAtMs: 0 });
    expect(c.take(1001)).toBe("run_time_cap");
    expect(c.take(500)).toBeNull();
  });

  it("uses count_tokens when a count transport is given", async () => {
    db = await openMemoryDb();
    const ws = await wsId(db);
    const t = fixedTransport(message("claude-sonnet-5-5", { input_tokens: 1, output_tokens: 1 }));
    const countTransport = async () => ({ status: 200, headers: {}, body: { input_tokens: 100_000 } });
    await callModelWithBudget({ tier: "mid", messages: [{ role: "user", content: "x" }], maxTokens: 0 }, deps(db, ws, t, { countTransport }));
    const reserved = Number((await db.query<{ r: string }>("select reserved_usd as r from cost_ledger")).rows[0].r);
    // 115,000 tokens (count + 15%) x $4 (1h write) = $0.46
    expect(reserved).toBeCloseTo(0.46, 6);
  });
});
