// BP-05b tests-first (tests-ahead draft): "Research more accounts" replaces BP-03d's test-only
// bulk-run route (RESEARCH.more; AGENTS §5 step 3; GC-G3 re-test).
//
// Module API these tests fix for the builder:
//   @/lib/accounts/research-more
//     estimateResearchMore(db, ws, { accounts }) ->
//       { ok: false, message: "Finish step 0 first" } | { ok: true, estimate: BulkEstimate (BP-03d) }
//       (firstRun = no bulk run yet in this workspace)
//     startResearchMore(db, ctx, { accounts, nowMs, zone, idempotencyId }) ->
//       { ok: true, accepted, message: "Started: researching N accounts" } |
//       { ok: false, message }  (step 0 missing, over the daily limit, non-Owner)
//   It reuses BP-03d's estimateBulkRun / startBulkRun (cost reserved, bulk_runs row) and
//   BP-05a's step-0 gate; it never bypasses either.
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { count, idem, seedWorkspace } from "../support/accounts";
import { T0, ZONE, capTo } from "../support/cost";
import { FIRST_RUN_LIMIT, FIRST_RUN_REASON } from "@/lib/cost/estimate";
import { estimateResearchMore, startResearchMore } from "@/lib/accounts/research-more";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-05b Research more accounts (RESEARCH.more, GC-G3 re-test)", () => {
  it("a first request for 25 accounts shows the estimate and is capped at 10 with the reason", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md AT7 "Given a first \"Research more accounts\" request for 25 accounts Then the estimate shows and the run is capped at 10 with the reason (GC-G3 re-test)"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const est = await estimateResearchMore(db, ctx.ws, { accounts: 25 });
    expect(est.ok).toBe(true);
    if (!est.ok) return;
    expect(FIRST_RUN_LIMIT).toBe(10);
    expect(est.estimate).toMatchObject({ requested: 25, accepted: 10, cappedReason: FIRST_RUN_REASON });
    expect(est.estimate.usd).toBeGreaterThan(0);
    const r = await startResearchMore(db, ctx, { accounts: 25, nowMs: T0, zone: ZONE, idempotencyId: idem("more") });
    expect(r).toMatchObject({ ok: true, accepted: 10 });
    if (r.ok) expect(r.message).toMatch(/researching 10 accounts/i);
    const runs = (await db.query<{ requested_count: number; accepted_count: number }>("select requested_count, accepted_count from bulk_runs")).rows;
    expect(runs).toEqual([{ requested_count: 25, accepted_count: 10 }]);
    expect(await count(db, "select 1 from cost_ledger where status = 'reserved'")).toBeGreaterThan(0);
  });

  it("after the first run, the next request is not capped at 10", async () => {
    // @spec: docs/spec/GUARDRAILS_CODE.md GC-G3 "first bulk run capped at 10"; BP-03d estimateBulkRun firstRun
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await capTo(db, ctx.ws, 1000);
    expect((await startResearchMore(db, ctx, { accounts: 12, nowMs: T0, zone: ZONE, idempotencyId: idem("more") })).ok).toBe(true);
    const est = await estimateResearchMore(db, ctx.ws, { accounts: 25 });
    expect(est.ok && est.estimate).toMatchObject({ requested: 25, accepted: 25, cappedReason: null });
  });

  it("step 0 missing: estimate and start both refuse with \"Finish step 0 first\"; nothing reserved", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md RESEARCH.more "step 0 missing: \"Finish step 0 first\""
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed", { step0: false });
    expect(await estimateResearchMore(db, ctx.ws, { accounts: 5 })).toEqual({ ok: false, message: "Finish step 0 first" });
    const r = await startResearchMore(db, ctx, { accounts: 5, nowMs: T0, zone: ZONE, idempotencyId: idem("more") });
    expect(r).toMatchObject({ ok: false, message: "Finish step 0 first" });
    expect(await count(db, "select 1 from bulk_runs")).toBe(0);
    expect(await count(db, "select 1 from cost_ledger")).toBe(0);
  });

  it("over the daily limit: refused with the reason; no run row, nothing reserved", async () => {
    // @spec: prompts/BP-05b-accounts-screens.md RESEARCH.more "Over the cap ...: capped or refused with the reason"
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    await capTo(db, ctx.ws, 0.01);
    const r = await startResearchMore(db, ctx, { accounts: 5, nowMs: T0, zone: ZONE, idempotencyId: idem("more") });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toMatch(/daily limit/i);
    expect(await count(db, "select 1 from bulk_runs")).toBe(0);
    expect(await count(db, "select 1 from cost_ledger where status = 'reserved'")).toBe(0);
  });

  it("a request for 0 or a non-whole number of accounts is refused", async () => {
    // @spec: docs/STANDARDS.md validate inputs at the boundary
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    for (const accounts of [0, -3, 2.5]) {
      const r = await startResearchMore(db, ctx, { accounts, nowMs: T0, zone: ZONE, idempotencyId: idem("more") });
      expect(r.ok).toBe(false);
    }
    expect(await count(db, "select 1 from bulk_runs")).toBe(0);
  });

  it("the same Start twice with one idempotency id starts one run", async () => {
    // @spec: docs/spec/ARCHITECTURE_V2_INTEGRITY.md idempotent actions; BUG_PREVENTION double press
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const key = idem("more");
    await startResearchMore(db, ctx, { accounts: 4, nowMs: T0, zone: ZONE, idempotencyId: key });
    await startResearchMore(db, ctx, { accounts: 4, nowMs: T0, zone: ZONE, idempotencyId: key });
    expect(await count(db, "select 1 from bulk_runs")).toBe(1);
  });

  it("v1: a Viewer cannot start research (the map keeps Member's right for BP-32)", async () => {
    // @spec: PERMISSIONS.md "Run research / add accounts / bulk run (within cost cap) | ✓ | ✓ | ✓ | –"; D118
    db = await openMemoryDb();
    const ctx = await seedWorkspace(db, "seed");
    const r = await startResearchMore(db, { ...ctx, role: "viewer" }, { accounts: 4, nowMs: T0, zone: ZONE, idempotencyId: idem("more") });
    expect(r.ok).toBe(false);
    expect(await count(db, "select 1 from bulk_runs")).toBe(0);
  });
});
