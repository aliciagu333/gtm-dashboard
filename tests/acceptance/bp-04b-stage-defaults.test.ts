// BP-04b tests-first (tests-ahead draft): stage seeding from STAGE_PLAYBOOKS, the traction
// answer, and "three stages give three different default sets" (F-S1-05).
//
// Module API these tests fix (the builder implements it):
//   @/lib/stage/seed     STAGE_SEEDS[stage] = { criteria, sequenceTemplate, decisionRules, budgets }
//                        LOCKED (area -> STAGE_PLAYBOOKS §9 locked text)
//   @/lib/stage/actions  pickTraction(db, ctx, { traction, idempotencyId })
//   @/lib/stage/config   readActiveConfig(db, ws) -> full active config (criteria, sequence
//                        template, decision rules) or null; createStageConfigReader(db) (CT-1)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import {
  DOC_DECISION_RULES,
  DOC_SEQUENCE,
  REQUIRED,
  STAGES,
  TRACTION,
  count,
  docCriteria,
  docLocked,
  docWindows,
  idem,
  ownerCtx,
} from "../support/stage";
import { STAGE_SEEDS, LOCKED } from "@/lib/stage/seed";
import { pickTraction } from "@/lib/stage/actions";
import { readActiveConfig } from "@/lib/stage/config";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-04b seed files match STAGE_PLAYBOOKS (KPI: 0 stage defaults that differ)", () => {
  for (const stage of STAGES) {
    it(`${stage}: the 10 rubric criteria are the §2 criteria, in order`, () => {
      // ref: prompts/BP-04b-stage-pace-defaults.md "the 10-criterion rubric ... from STAGE_PLAYBOOKS, as seed data files checked against the doc by a test"
      // @spec: prompts/BP-04b-stage-pace-defaults.md "from STAGE_PLAYBOOKS, as seed data files checked against the doc by a test"
      const seed = STAGE_SEEDS[stage];
      expect(seed.criteria.map((c) => c.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(seed.criteria.map((c) => c.label)).toEqual(docCriteria()[stage].map((c) => c.label));
    });

    it(`${stage}: required flags are the AGENTS §4 defaults (pre-seed: also the §2 **required** marks)`, () => {
      // ref: docs/spec/AGENTS.md §4 "Required criteria (default)"; docs/design/STAGE_PLAYBOOKS.md §2
      // @spec: docs/spec/AGENTS.md "Required criteria (default)"
      const seed = STAGE_SEEDS[stage];
      expect(seed.criteria.filter((c) => c.required).map((c) => c.position)).toEqual(REQUIRED[stage]);
      const marked = docCriteria()[stage].filter((c) => c.requiredInDoc).map((c) => c.position);
      for (const p of marked) expect(REQUIRED[stage]).toContain(p);
    });

    it(`${stage}: freshness windows match the windows written in §2, and every window is positive`, () => {
      // ref: docs/design/STAGE_PLAYBOOKS.md §2 "it counts only with a source URL and a date inside its freshness window"
      // @spec: docs/design/STAGE_PLAYBOOKS.md "it counts only with a source URL and a date inside its freshness window"
      const seed = STAGE_SEEDS[stage];
      for (const c of seed.criteria) expect(c.freshnessDays).toBeGreaterThan(0);
      for (const [pos, days] of Object.entries(docWindows()[stage])) {
        expect({ pos, days: seed.criteria[Number(pos) - 1].freshnessDays }).toEqual({ pos, days });
      }
    });

    it(`${stage}: search / fetch budgets are AGENTS §4's`, () => {
      // ref: docs/spec/AGENTS.md §4 "Search / fetch budget (L) 8 / 20 · 6 / 15 · 8 / 25"
      // @spec: docs/spec/AGENTS.md
      const want = { pre_seed: [8, 20], seed: [6, 15], series_a_plus: [8, 25] }[stage];
      expect([STAGE_SEEDS[stage].budgets.search, STAGE_SEEDS[stage].budgets.fetch]).toEqual(want);
    });

    it(`${stage}: decision rules are the §7 thresholds, every one a judgment ("our estimate")`, () => {
      // ref: docs/design/STAGE_PLAYBOOKS.md §7 "Metrics and decision rules (all thresholds L, editable)"
      // @spec: docs/design/STAGE_PLAYBOOKS.md "Metrics and decision rules (all thresholds L, editable)"
      const rules = STAGE_SEEDS[stage].decisionRules;
      for (const [key, value] of Object.entries(DOC_DECISION_RULES[stage])) {
        expect({ key, rule: rules[key] }).toEqual({ key, rule: { value, isJudgment: true } });
      }
    });
  }

  it("sequence templates are the §5 defaults", () => {
    // ref: docs/design/STAGE_PLAYBOOKS.md §5 "Default"
    // @spec: docs/design/STAGE_PLAYBOOKS.md "Default"
    const strip = (steps: readonly { day: number; channel: string; optional?: boolean }[]) =>
      steps.map((s) => ({ day: s.day, channel: s.channel, ...(s.optional ? { optional: true } : {}) }));
    expect(strip(STAGE_SEEDS.pre_seed.sequenceTemplate.steps)).toEqual(DOC_SEQUENCE.pre_seed);
    expect(strip(STAGE_SEEDS.seed.sequenceTemplate.steps)).toEqual(DOC_SEQUENCE.seed);
    const a = STAGE_SEEDS.series_a_plus.sequenceTemplate;
    expect(a.contacts).toEqual(DOC_SEQUENCE.series_a_plus.contacts);
    const span = Math.max(...a.steps.map((s) => s.day)) - Math.min(...a.steps.map((s) => s.day));
    expect(span).toBeGreaterThanOrEqual(DOC_SEQUENCE.series_a_plus.spanDays.min);
    expect(span).toBeLessThanOrEqual(DOC_SEQUENCE.series_a_plus.spanDays.max);
  });

  it("the locked items are exactly the §9 'Locked (all stages)' column", () => {
    // ref: prompts/BP-04b-stage-pace-defaults.md "Locked items are exactly the STAGE_PLAYBOOKS §9 'Locked' column"
    // @spec: prompts/BP-04b-stage-pace-defaults.md "Locked"
    expect(LOCKED).toEqual(docLocked());
  });

  it("no seed value carries a score, a percentage fit or an internal code in founder-facing text", () => {
    // ref: CLAUDE.md "fit shown as 'Meets N of 10', never a %"; docs/design/UI_COPY.md §3 rule 6
    // @spec: CLAUDE.md "Meets N of 10"
    for (const stage of STAGES) {
      for (const c of STAGE_SEEDS[stage].criteria) {
        expect(c.label).not.toMatch(/\(L\)|\bF-S|\bD\d{2,}|\bAG-\d/);
      }
    }
  });
});

describe("BP-04b step 3 maps the traction answer to a stage and seeds its defaults", () => {
  for (const [traction, stage] of Object.entries(TRACTION) as [keyof typeof TRACTION, (typeof STAGES)[number]][]) {
    it(`"${traction}" -> ${stage}: stage, history row, config v1, rubric, rules and sequence template seeded`, async () => {
      // ref: prompts/BP-04b-stage-pace-defaults.md SETUP.stage.pick "Stage history row; config v1, rubric, rules, sequence template seeded"
      // @spec: prompts/BP-04b-stage-pace-defaults.md "Stage history row; config v1, rubric, rules, sequence template seeded"
      db = await openMemoryDb();
      const ctx = await ownerCtx(db);
      const res = await pickTraction(db, ctx, { traction, idempotencyId: idem("stage") });
      expect(res.ok).toBe(true);

      const w = await db.query<{ current_stage: string }>("select current_stage from workspaces where id = $1", [ctx.ws]);
      expect(w.rows[0].current_stage).toBe(stage);
      expect(await count(db, "select 1 from workspace_stage_history where workspace_id = $1 and ended_at is null and stage = $2", [ctx.ws, stage])).toBe(1);
      expect(await count(db, "select 1 from agent_configs where workspace_id = $1 and stage = $2 and version = 1", [ctx.ws, stage])).toBe(1);
      expect(await count(db, "select 1 from icp_criteria c join icp_rubrics r on r.id = c.rubric_id where r.workspace_id = $1", [ctx.ws])).toBe(10);
      expect(await count(db, "select 1 from stage_rules where workspace_id = $1 and stage = $2", [ctx.ws, stage])).toBeGreaterThanOrEqual(
        Object.keys(DOC_DECISION_RULES[stage]).length,
      );

      const cfg = await readActiveConfig(db, ctx.ws);
      expect(cfg?.stage).toBe(stage);
      expect(cfg?.version).toBe(1);
      expect(cfg?.criteria.map((c) => c.label)).toEqual(docCriteria()[stage].map((c) => c.label));
      expect(cfg?.criteria.filter((c) => c.required).map((c) => c.position)).toEqual(REQUIRED[stage]);
      expect(cfg?.sequenceTemplate.steps.length).toBeGreaterThan(0);
      for (const [key, value] of Object.entries(DOC_DECISION_RULES[stage])) expect(cfg?.decisionRules[key]?.value).toBe(value);
    });
  }

  it("the three stages give three different default sets (rubric, required flags, windows, sequence, decision rules)", async () => {
    // ref: prompts/BP-04b-stage-pace-defaults.md acceptance 1 (F-S1-05) "differ per STAGE_PLAYBOOKS"
    // @spec: prompts/BP-04b-stage-pace-defaults.md "differ per STAGE_PLAYBOOKS"
    const sets: Record<string, unknown>[] = [];
    for (const traction of Object.keys(TRACTION) as (keyof typeof TRACTION)[]) {
      db = await openMemoryDb();
      const ctx = await ownerCtx(db);
      expect((await pickTraction(db, ctx, { traction, idempotencyId: idem("stage") })).ok).toBe(true);
      const cfg = await readActiveConfig(db, ctx.ws);
      sets.push({
        labels: cfg?.criteria.map((c) => c.label),
        required: cfg?.criteria.filter((c) => c.required).map((c) => c.position),
        windows: cfg?.criteria.map((c) => c.freshnessDays),
        sequence: cfg?.sequenceTemplate.steps.map((s) => `${s.day}:${s.channel}`),
        rules: Object.keys(cfg?.decisionRules ?? {}).sort(),
      });
      await db.close();
      db = null;
    }
    for (const key of ["labels", "required", "windows", "sequence", "rules"]) {
      const distinct = new Set(sets.map((s) => JSON.stringify(s[key])));
      expect({ key, distinct: distinct.size }).toEqual({ key, distinct: 3 });
    }
  });

  it("Back and Continue again on step 3 (same answer) seeds once: one history row, one config (UI-91)", async () => {
    // ref: docs/spec/BUG_PREVENTION.md UI-91 (standing); prompts/BP-04a-onboarding-start.md "Every step is idempotent"
    // @spec: docs/spec/BUG_PREVENTION.md "UI-91"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    const id = idem("stage");
    expect((await pickTraction(db, ctx, { traction: "customers_1_30", idempotencyId: id })).ok).toBe(true);
    await pickTraction(db, ctx, { traction: "customers_1_30", idempotencyId: id }); // double click
    await pickTraction(db, ctx, { traction: "customers_1_30", idempotencyId: idem("stage") }); // Back, Continue
    expect(await count(db, "select 1 from workspace_stage_history where workspace_id = $1", [ctx.ws])).toBe(1);
    expect(await count(db, "select 1 from agent_configs where workspace_id = $1", [ctx.ws])).toBe(1);
    expect(await count(db, "select 1 from icp_rubrics where workspace_id = $1", [ctx.ws])).toBe(1);
  });

  it("an unknown traction answer is refused and seeds nothing", async () => {
    // ref: docs/spec/BUG_PREVENTION.md UI-60 (one validation schema); prompts/BP-04b SETUP.stage.pick
    // @spec: docs/spec/BUG_PREVENTION.md "UI-60"
    db = await openMemoryDb();
    const ctx = await ownerCtx(db);
    const res = await pickTraction(db, ctx, { traction: "unicorn" as never, idempotencyId: idem("stage") });
    expect(res.ok).toBe(false);
    expect(await count(db, "select 1 from agent_configs")).toBe(0);
    expect(await count(db, "select 1 from workspace_stage_history")).toBe(0);
  });
});
