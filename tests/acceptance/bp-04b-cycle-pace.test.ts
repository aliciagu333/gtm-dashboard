// BP-04b tests-first (tests-ahead draft): the sales-cycle question (F-S1-13, D168), step 5
// "Time and pace", and registering steps 3 / cycle / 5 in the CT-1 setup-step registry.
//
// Module API these tests fix:
//   @/lib/stage/actions        pickSalesCycle(db, ctx, { cycle, idempotencyId }),
//                              savePace(db, ctx, { minutes, weeklyGoal, idempotencyId })
//   @/lib/stage/config         readStageRules(db, ws) -> Record<key, { value, isJudgment }> (current values)
//   @/lib/stage/setup-steps    registerStageSteps(registry, db): ids "stage" (order 30),
//                              "cycle" (order 35), "pace" (order 50), home "BP-04b"
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import { SLIP_DEFAULTS, type SalesCycle, auditRows, changeCounter, count, idem, ownerCtx } from "../support/stage";
import { createFakeSetupRegistry } from "../support/contracts/setup-steps";
import { pickTraction, pickSalesCycle, savePace } from "@/lib/stage/actions";
import { readStageRules } from "@/lib/stage/config";
import { registerStageSteps } from "@/lib/stage/setup-steps";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

async function seeded(): Promise<{ db: Db; ctx: Awaited<ReturnType<typeof ownerCtx>> }> {
  const d = await openMemoryDb();
  const ctx = await ownerCtx(d);
  expect((await pickTraction(d, ctx, { traction: "customers_1_30", idempotencyId: idem("stage") })).ok).toBe(true);
  return { db: d, ctx };
}

describe("BP-04b sales-cycle answer sets the slip-flag defaults (acceptance 5, F-S1-13)", () => {
  for (const cycle of Object.keys(SLIP_DEFAULTS) as SalesCycle[]) {
    it(`"${cycle}" stores sales_cycle and the prompt's table values, each marked as our estimate`, async () => {
      // ref: prompts/BP-04b-stage-pace-defaults.md sales-cycle table (D168); acceptance 5
      // @spec: prompts/BP-04b-stage-pace-defaults.md "D168"
      const s = await seeded();
      db = s.db;
      const audit0 = await auditRows(db);
      expect((await pickSalesCycle(db, s.ctx, { cycle, idempotencyId: idem("cycle") })).ok).toBe(true);
      expect(await auditRows(db)).toBeGreaterThan(audit0);
      const w = await db.query<{ sales_cycle: string }>("select sales_cycle from workspaces where id = $1", [s.ctx.ws]);
      expect(w.rows[0].sales_cycle).toBe(cycle);
      const rules = await readStageRules(db, s.ctx.ws);
      for (const [key, value] of Object.entries(SLIP_DEFAULTS[cycle])) {
        expect({ key, rule: rules[key] }).toEqual({ key, rule: { value, isJudgment: true } });
      }
    });
  }

  it("changing the answer changes the defaults accordingly (short -> long cycle)", async () => {
    // ref: prompts/BP-04b-stage-pace-defaults.md acceptance 5 "the slip-flag defaults in stage_rules change accordingly"
    // @spec: prompts/BP-04b-stage-pace-defaults.md "the slip-flag defaults in stage_rules change accordingly"
    const s = await seeded();
    db = s.db;
    await pickSalesCycle(db, s.ctx, { cycle: "lt_1m", idempotencyId: idem("cycle") });
    expect((await readStageRules(db, s.ctx.ws)).slip_no_meeting_days.value).toBe(7);
    await pickSalesCycle(db, s.ctx, { cycle: "6m_plus", idempotencyId: idem("cycle") });
    const rules = await readStageRules(db, s.ctx.ws);
    expect(rules.slip_no_next_step_days.value).toBe(10);
    expect(rules.slip_no_meeting_days.value).toBe(21);
    expect(rules.slip_close_date_moves.value).toBe(2);
  });

  it("an unknown cycle is refused; nothing is written", async () => {
    // ref: docs/spec/BUG_PREVENTION.md UI-60; FEATURES F-S1-13 "(<1 mo / 1–3 / 3–6 / 6+)"
    // @spec: docs/spec/BUG_PREVENTION.md "UI-60"
    const s = await seeded();
    db = s.db;
    const cc = await changeCounter(db);
    expect(await pickSalesCycle(db, s.ctx, { cycle: "2_weeks" as never, idempotencyId: idem("cycle") })).toMatchObject({ ok: false, code: "invalid" });
    expect(await changeCounter(db)).toBe(cc);
  });

  it("the slip thresholds survive a stage switch (they follow the sales cycle, not the stage)", async () => {
    // ref: prompts/BP-04b sales-cycle defaults; BP-18 reads them "from the sales-cycle answer (BP-04b stage_rules)"
    // @spec: prompts/BP-04b-stage-pace-defaults.md "BP-18"
    const s = await seeded();
    db = s.db;
    await pickSalesCycle(db, s.ctx, { cycle: "3_6m", idempotencyId: idem("cycle") });
    const { switchStage } = await import("@/lib/stage/actions");
    expect((await switchStage(db, s.ctx, { to: "series_a_plus", idempotencyId: idem("switch") })).ok).toBe(true);
    const rules = await readStageRules(db, s.ctx.ws);
    expect([rules.slip_no_next_step_days.value, rules.slip_no_meeting_days.value, rules.slip_close_date_moves.value]).toEqual([7, 14, 2]);
  });
});

describe("BP-04b step 5 Time and pace", () => {
  for (const minutes of [10, 20, 30] as const) {
    it(`${minutes} minutes a day and a weekly goal are saved on the Owner's membership and the workspace`, async () => {
      // ref: prompts/BP-04b SETUP.pace.save "time_budget_min, goal saved"; SCREENS_SPEC §2 step 5
      // @spec: prompts/BP-04b-stage-pace-defaults.md "time_budget_min, goal saved"
      const s = await seeded();
      db = s.db;
      const audit0 = await auditRows(db);
      expect((await savePace(db, s.ctx, { minutes, weeklyGoal: 4, idempotencyId: idem("pace") })).ok).toBe(true);
      expect(await auditRows(db)).toBeGreaterThan(audit0);
      const m = await db.query<{ t: number }>("select time_budget_min as t from memberships where workspace_id = $1 and role = 'owner'", [s.ctx.ws]);
      expect(Number(m.rows[0].t)).toBe(minutes);
      const w = await db.query<{ g: number }>("select weekly_goal as g from workspaces where id = $1", [s.ctx.ws]);
      expect(Number(w.rows[0].g)).toBe(4);
    });
  }

  const bad = [
    { minutes: 15, weeklyGoal: 3 },
    { minutes: 20, weeklyGoal: 0 },
    { minutes: 20, weeklyGoal: 11 },
    { minutes: 20, weeklyGoal: 2.5 },
  ];
  for (const b of bad) {
    it(`refuses minutes ${b.minutes} / goal ${b.weeklyGoal} (choices are 10/20/30 and 1–10)`, async () => {
      // ref: prompts/BP-04b-stage-pace-defaults.md step 5 "minutes per day (10 / 20 / 30) ... choices 1–10, default 3"
      // @spec: prompts/BP-04b-stage-pace-defaults.md "minutes per day (10 / 20 / 30)"
      const s = await seeded();
      db = s.db;
      const cc = await changeCounter(db);
      expect(await savePace(db, s.ctx, { ...b, idempotencyId: idem("pace") } as never)).toMatchObject({ ok: false, code: "invalid" });
      expect(await changeCounter(db)).toBe(cc);
    });
  }
});

describe("BP-04b registers its setup steps in the wizard registry (CT-1 setup-steps)", () => {
  it("adds stage (30), cycle (35) and pace (50) after BP-04a's company step; resume follows saved answers", async () => {
    // ref: src/lib/contracts/setup-steps.ts "BP-04b (stage, sales cycle, time and pace)"; prompts/BP-04b "a founder who never finishes step 5"
    // @spec: src/lib/contracts/setup-steps.ts "BP-04b (stage, sales cycle, time and pace)"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    const registry = createFakeSetupRegistry();
    registry.register({ id: "company", order: 20, home: "BP-04a", isDone: async () => true });
    registerStageSteps(registry, db);
    const mine = registry.steps().filter((s) => s.home === "BP-04b");
    expect(mine.map((s) => [s.id, s.order])).toEqual([["stage", 30], ["cycle", 35], ["pace", 50]]);

    const at = async () => (await registry.resumeAt({ ws: ctx.ws }))?.id ?? null;
    expect(await at()).toBe("stage");
    await pickTraction(db, ctx, { traction: "no_customers", idempotencyId: idem("stage") });
    expect(await at()).toBe("cycle");
    await pickSalesCycle(db, ctx, { cycle: "1_3m", idempotencyId: idem("cycle") });
    expect(await at()).toBe("pace"); // a founder who never finishes step 5 comes back to it
    await savePace(db, ctx, { minutes: 10, weeklyGoal: 3, idempotencyId: idem("pace") });
    expect(await at()).toBeNull();
  });

  it("isDone is read-only (no writes while the wizard works out where to resume)", async () => {
    // ref: src/lib/contracts/setup-steps.ts "isDone ... Read-only and idempotent"
    // @spec: src/lib/contracts/setup-steps.ts "Read-only and idempotent"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    const registry = createFakeSetupRegistry();
    registerStageSteps(registry, db);
    const cc = await changeCounter(db);
    for (const s of registry.steps()) await s.isDone({ ws: ctx.ws });
    expect(await changeCounter(db)).toBe(cc);
    expect(await count(db, "select 1 from audit_log")).toBe(0);
  });
});
