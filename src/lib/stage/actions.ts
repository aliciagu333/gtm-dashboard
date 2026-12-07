/**
 * Founder actions for stage, sales cycle and pace (BP-04b contract rows SETUP.stage.pick,
 * SETUP.cycle.pick, SETUP.pace.save, SETTINGS.stage.switch, SETTINGS.defaults.save,
 * SETTINGS.plain.toggle, SETUP.agentcard.ok). Every state change goes through the one action
 * wrapper (runAction: Owner check, validation, idempotency, one audit row). Stage defaults are
 * data: each save or switch writes a NEW config version that owns its own rubric, so records
 * made under an older version keep reading it (AGENTS §6). A switch never touches jobs or
 * approved work (D104).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import type { CompanyStage } from "../contracts/stage-config";
import {
  CHANNELS,
  LOCKED_KEYS,
  SALES_CYCLES,
  SLIP_DEFAULTS,
  SLIP_KEYS,
  STAGES,
  STAGE_NAMES,
  STAGE_SEEDS,
  TRACTION_STAGE,
  type Channel,
  type DecisionRule,
  type SalesCycle,
  type SeedCriterion,
  type SequenceStep,
  type SequenceTemplate,
  type StageSeed,
  type Traction,
} from "./seed";
import { readActiveConfig, readConfigVersion, readCurrentStage, readLatestConfig, type ActiveConfig } from "./config";

type Tx = PgClient;

// --- shared helpers (inside the wrapper's transaction) ----------------------------------------

async function ownerMembershipId(tx: Pick<PgClient, "query">, ws: string): Promise<string | null> {
  const r = await tx.query<{ id: string }>(
    "select id from memberships where workspace_id = $1 and role = 'owner' and status <> 'removed' limit 1",
    [ws],
  );
  return r.rows[0]?.id ?? null;
}

interface ConfigContent {
  criteria: SeedCriterion[];
  sequenceTemplate: SequenceTemplate;
  decisionRules: Record<string, DecisionRule>;
  budgets: { search: number; fetch: number };
}

function contentOf(c: ActiveConfig | StageSeed): ConfigContent {
  return {
    criteria: c.criteria.map((x) => ({ ...x })),
    sequenceTemplate: { ...c.sequenceTemplate, steps: c.sequenceTemplate.steps.map((s) => ({ ...s })) },
    decisionRules: Object.fromEntries(Object.entries(c.decisionRules).map(([k, v]) => [k, { ...v }])),
    budgets: { ...c.budgets },
  };
}

/** Keep stage_rules (the current editable thresholds) in step with the stage's newest config. */
async function syncStageRules(tx: Tx, ws: string, stage: CompanyStage, rules: Record<string, DecisionRule>): Promise<void> {
  const keys = Object.keys(rules);
  await tx.query("delete from stage_rules where workspace_id = $1 and stage = $2 and not (key = any($3::text[]))", [ws, stage, keys]);
  for (const [key, rule] of Object.entries(rules)) {
    await tx.query(
      `insert into stage_rules (workspace_id, stage, key, value, is_judgment) values ($1, $2, $3, $4, $5)
       on conflict (workspace_id, stage, key) do update set value = excluded.value, is_judgment = excluded.is_judgment
       where stage_rules.value is distinct from excluded.value or stage_rules.is_judgment is distinct from excluded.is_judgment`,
      [ws, stage, key, rule.value, rule.isJudgment],
    );
  }
}

/** Write a new config version (its own rubric + 10 criteria) and return the version number. */
async function writeConfigVersion(
  tx: Tx,
  ws: string,
  stage: CompanyStage,
  content: ConfigContent,
  source: "seed" | "edit" | "undo" | "switch",
): Promise<number> {
  const v = await tx.query<{ v: number }>(
    "select coalesce(max(version), 0)::int + 1 as v from agent_configs where workspace_id = $1 and stage = $2",
    [ws, stage],
  );
  const version = Number(v.rows[0].v);
  const rub = await tx.query<{ id: string }>("insert into icp_rubrics (workspace_id, stage) values ($1, $2) returning id", [ws, stage]);
  const rubricId = rub.rows[0].id;
  for (const c of content.criteria) {
    await tx.query(
      "insert into icp_criteria (workspace_id, rubric_id, position, label, required, freshness_days) values ($1, $2, $3, $4, $5, $6)",
      [ws, rubricId, c.position, c.label.trim(), c.required, c.freshnessDays],
    );
  }
  await tx.query(
    `insert into agent_configs (workspace_id, stage, version, rubric_id, budgets, sequence_template, decision_rules, source)
     values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8)`,
    [
      ws,
      stage,
      version,
      rubricId,
      JSON.stringify(content.budgets),
      JSON.stringify(content.sequenceTemplate),
      JSON.stringify(content.decisionRules),
      source,
    ],
  );
  await syncStageRules(tx, ws, stage, content.decisionRules);
  return version;
}

/** Move the workspace to `to`: close the open history row, open a new one, new config version. */
async function moveToStage(tx: Tx, ws: string, to: CompanyStage): Promise<{ version: number }> {
  const changedBy = await ownerMembershipId(tx, ws);
  await tx.query("update workspace_stage_history set ended_at = now() where workspace_id = $1 and ended_at is null", [ws]);
  await tx.query("insert into workspace_stage_history (workspace_id, stage, started_at, changed_by) values ($1, $2, now(), $3)", [
    ws,
    to,
    changedBy,
  ]);
  // Switching back to a stage carries that stage's own newest defaults (with the founder's
  // earlier edits) forward as a new version; a first visit starts from the seed data.
  const prior = await readLatestConfig(tx, ws, to);
  const version = await writeConfigVersion(tx, ws, to, contentOf(prior ?? STAGE_SEEDS[to]), prior ? "switch" : "seed");
  await tx.query("update workspaces set current_stage = $2 where id = $1", [ws, to]);
  return { version };
}

async function hasColumn(tx: Pick<PgClient, "query">, table: string, column: string): Promise<boolean> {
  const r = await tx.query<{ n: number }>(
    "select count(*)::int as n from information_schema.columns where table_schema = 'public' and table_name = $1 and column_name = $2",
    [table, column],
  );
  return Number(r.rows[0].n) > 0;
}

/**
 * D111: plain language is on by default for "No customers yet" and for services founders.
 * BP-04a's confirmed product profile carries the offering kind (D167); it is read only when
 * that column exists, so this works before and after BP-04a's migration.
 */
async function plainDefault(tx: Tx, ws: string, traction: Traction): Promise<boolean> {
  if (traction === "no_customers") return true;
  if (!(await hasColumn(tx, "workspaces", "product_profile"))) return false;
  const r = await tx.query<{ k: string | null }>("select product_profile->>'offering_kind' as k from workspaces where id = $1", [ws]);
  return r.rows[0]?.k === "services";
}

const isInt = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v);
const isStage = (v: unknown): v is CompanyStage => typeof v === "string" && (STAGES as readonly string[]).includes(v);

// --- SETUP.stage.pick ---------------------------------------------------------------------------

export const PICK_STAGE_MESSAGE = "Pick the one closest to you.";

export async function pickTraction(
  db: Db,
  ctx: ActionContext,
  input: { traction: Traction; idempotencyId: string },
): Promise<ActionResult<{ stage: CompanyStage; changed: boolean }>> {
  return runAction(db, ctx, {
    name: "setup.stage.pick",
    idempotencyId: input.idempotencyId,
    input: input.traction,
    subject: ctx.ws,
    validate: (t) => (typeof t === "string" && Object.hasOwn(TRACTION_STAGE, t) ? true : PICK_STAGE_MESSAGE),
    run: async (tx) => {
      const stage = TRACTION_STAGE[input.traction];
      const current = await readCurrentStage(tx, ctx.ws);
      if (current === stage) return { stage, changed: false }; // Back, then Continue with the same answer
      await moveToStage(tx, ctx.ws, stage);
      const on = await plainDefault(tx, ctx.ws, input.traction);
      const owner = await ownerMembershipId(tx, ctx.ws);
      await tx.query("update user_settings set plain_language = $2 where membership_id = $1", [owner, on]);
      return { stage, changed: true };
    },
  });
}

// --- SETUP.cycle.pick ---------------------------------------------------------------------------

export const PICK_CYCLE_MESSAGE = "Pick how long a sale usually takes.";

export async function pickSalesCycle(
  db: Db,
  ctx: ActionContext,
  input: { cycle: SalesCycle; idempotencyId: string },
): Promise<ActionResult<{ cycle: SalesCycle }>> {
  return runAction(db, ctx, {
    name: "setup.cycle.pick",
    idempotencyId: input.idempotencyId,
    input: input.cycle,
    subject: ctx.ws,
    validate: (c) => (typeof c === "string" && (SALES_CYCLES as readonly string[]).includes(c) ? true : PICK_CYCLE_MESSAGE),
    run: async (tx) => {
      await tx.query("update workspaces set sales_cycle = $2 where id = $1", [ctx.ws, input.cycle]);
      // Slip-flag defaults follow the sales cycle (stage null), all our estimate (D168).
      for (const [key, value] of Object.entries(SLIP_DEFAULTS[input.cycle])) {
        await tx.query(
          `insert into stage_rules (workspace_id, stage, key, value, is_judgment) values ($1, null, $2, $3, true)
           on conflict (workspace_id, stage, key) do update set value = excluded.value, is_judgment = true`,
          [ctx.ws, key, value],
        );
      }
      return { cycle: input.cycle };
    },
  });
}

// --- SETUP.pace.save ----------------------------------------------------------------------------

export const MINUTES_CHOICES = [10, 20, 30] as const;
export const GOAL_DEFAULT = 3;

export async function savePace(
  db: Db,
  ctx: ActionContext,
  input: { minutes: 10 | 20 | 30; weeklyGoal: number; idempotencyId: string },
): Promise<ActionResult<{ minutes: number; weeklyGoal: number }>> {
  return runAction(db, ctx, {
    name: "setup.pace.save",
    idempotencyId: input.idempotencyId,
    input: { minutes: input.minutes, weeklyGoal: input.weeklyGoal },
    subject: ctx.ws,
    validate: (raw) => {
      const v = raw as { minutes: unknown; weeklyGoal: unknown };
      if (!(MINUTES_CHOICES as readonly unknown[]).includes(v.minutes)) return "Pick 10, 20 or 30 minutes a day.";
      if (!isInt(v.weeklyGoal) || v.weeklyGoal < 1 || v.weeklyGoal > 10) return "Pick a goal from 1 to 10.";
      return true;
    },
    run: async (tx) => {
      await tx.query(
        "update memberships set time_budget_min = $2 where workspace_id = $1 and role = 'owner' and status <> 'removed'",
        [ctx.ws, input.minutes],
      );
      await tx.query("update workspaces set weekly_goal = $2 where id = $1", [ctx.ws, input.weeklyGoal]);
      return { minutes: input.minutes, weeklyGoal: input.weeklyGoal };
    },
  });
}

// --- SETTINGS.stage.switch ----------------------------------------------------------------------

export type ChangeArea = "stage" | "criteria" | "required" | "windows" | "sequence" | "decision_rules" | "budgets";
export interface StageChange {
  area: ChangeArea;
  from: unknown;
  to: unknown;
}

const seqText = (t: SequenceTemplate): string[] => t.steps.map((s) => `${s.day}:${s.channel}${s.optional ? ":optional" : ""}`);
const ruleText = (r: Record<string, DecisionRule>): string[] =>
  Object.entries(r)
    .map(([k, v]) => `${k}=${v.value}`)
    .sort();

/** Read-only "what will change" preview for a switch to `to` (SETTINGS.stage.switch). */
export async function previewSwitch(db: Db, ws: string, to: CompanyStage): Promise<{ changes: StageChange[] }> {
  const from = await readActiveConfig(db, ws);
  const target = (await readLatestConfig(db, ws, to)) ?? STAGE_SEEDS[to];
  const pairs: StageChange[] = [
    { area: "stage", from: from?.stage ?? null, to },
    { area: "criteria", from: from?.criteria.map((c) => c.label) ?? [], to: target.criteria.map((c) => c.label) },
    {
      area: "required",
      from: from?.criteria.filter((c) => c.required).map((c) => c.position) ?? [],
      to: target.criteria.filter((c) => c.required).map((c) => c.position),
    },
    { area: "windows", from: from?.criteria.map((c) => c.freshnessDays) ?? [], to: target.criteria.map((c) => c.freshnessDays) },
    { area: "sequence", from: from ? seqText(from.sequenceTemplate) : [], to: seqText(target.sequenceTemplate) },
    { area: "decision_rules", from: from ? ruleText(from.decisionRules) : [], to: ruleText(target.decisionRules) },
    { area: "budgets", from: from ? { ...from.budgets } : null, to: { ...target.budgets } },
  ];
  return { changes: pairs.filter((p) => JSON.stringify(p.from) !== JSON.stringify(p.to)) };
}

export async function switchStage(
  db: Db,
  ctx: ActionContext,
  input: { to: CompanyStage; idempotencyId: string },
): Promise<ActionResult<{ stage: CompanyStage; changed: boolean }>> {
  return runAction(db, ctx, {
    name: "settings.stage.switch",
    idempotencyId: input.idempotencyId,
    input: input.to,
    subject: ctx.ws,
    validate: (to) => (isStage(to) ? true : "Pick pre-seed, seed or Series A+."),
    run: async (tx) => {
      const current = await readCurrentStage(tx, ctx.ws);
      if (current === input.to) return { stage: input.to, changed: false };
      // Approved work and running jobs are untouched (D104); only the config and history move.
      await moveToStage(tx, ctx.ws, input.to);
      return { stage: input.to, changed: true };
    },
  });
}

// --- SETTINGS.defaults.save ---------------------------------------------------------------------

export interface CriterionEdit {
  position: number;
  label?: string;
  required?: boolean;
  freshnessDays?: number;
}

export type DefaultsEdit =
  | ({ kind: "criterion" } & CriterionEdit)
  | { kind: "criteria"; items: CriterionEdit[] }
  | { kind: "rule"; key: string; value: number }
  | { kind: "rules"; values: Record<string, number> }
  | { kind: "sequence"; steps: SequenceStep[] };

export const MESSAGES = {
  noSetup: "Finish setup first: pick where you are.",
  position: "Pick a criterion from 1 to 10.",
  label: "Write the criterion in a few words.",
  window: "Enter a window of at least 1 day (up to 3650).",
  required: "Choose required or not.",
  locked: "This rule is fixed for every stage and can't be changed.",
  slip: "Stall timings follow your sales cycle. They aren't edited here.",
  unknownRule: "That rule isn't part of this stage.",
  ruleValue: "Enter a number above 0.",
  pctValue: "Enter a number from 0 to 100.",
  noSteps: "Add at least one step.",
  tooManySteps: "Use 12 steps or fewer.",
  stepDay: "Enter a day from 0 to 90.",
  stepOrder: "Put the steps in day order.",
  stepChannel: "Pick email or a LinkedIn step.",
  nothingToUndo: "There's nothing to undo.",
} as const;

function checkCriterion(e: CriterionEdit): true | string {
  if (!isInt(e.position) || e.position < 1 || e.position > 10) return MESSAGES.position;
  if (e.label !== undefined && (typeof e.label !== "string" || e.label.trim().length === 0 || e.label.trim().length > 200))
    return MESSAGES.label;
  if (e.required !== undefined && typeof e.required !== "boolean") return MESSAGES.required;
  if (e.freshnessDays !== undefined && (!isInt(e.freshnessDays) || e.freshnessDays < 1 || e.freshnessDays > 3650)) return MESSAGES.window;
  return true;
}

function checkRule(cfg: ActiveConfig, key: unknown, value: unknown): true | string {
  if (typeof key !== "string") return MESSAGES.unknownRule;
  if (LOCKED_KEYS.includes(key)) return MESSAGES.locked;
  if ((SLIP_KEYS as readonly string[]).includes(key)) return MESSAGES.slip;
  if (!Object.hasOwn(cfg.decisionRules, key)) return MESSAGES.unknownRule;
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > 100_000) return MESSAGES.ruleValue;
  if (key.endsWith("_pct") && value > 100) return MESSAGES.pctValue;
  return true;
}

function checkSteps(steps: unknown): true | string {
  if (!Array.isArray(steps) || steps.length === 0) return MESSAGES.noSteps;
  if (steps.length > 12) return MESSAGES.tooManySteps;
  let last = -1;
  for (const s of steps as SequenceStep[]) {
    if (!s || !isInt(s.day) || s.day < 0 || s.day > 90) return MESSAGES.stepDay;
    if (!(CHANNELS as readonly string[]).includes(s.channel)) return MESSAGES.stepChannel;
    if (s.optional !== undefined && typeof s.optional !== "boolean") return MESSAGES.stepChannel;
    if (s.day < last) return MESSAGES.stepOrder;
    last = s.day;
  }
  return true;
}

export function validateEdit(cfg: ActiveConfig | null, edit: DefaultsEdit): true | string {
  if (!cfg) return MESSAGES.noSetup;
  if (!edit || typeof edit !== "object") return MESSAGES.label;
  switch (edit.kind) {
    case "criterion":
      return checkCriterion(edit);
    case "criteria": {
      if (!Array.isArray(edit.items) || edit.items.length === 0) return MESSAGES.position;
      for (const e of edit.items) {
        const v = checkCriterion(e);
        if (v !== true) return v;
      }
      return true;
    }
    case "rule":
      return checkRule(cfg, edit.key, edit.value);
    case "rules": {
      const entries = Object.entries(edit.values ?? {});
      if (entries.length === 0) return MESSAGES.unknownRule;
      for (const [k, v] of entries) {
        const r = checkRule(cfg, k, v);
        if (r !== true) return r;
      }
      return true;
    }
    case "sequence":
      return checkSteps(edit.steps);
    default:
      return MESSAGES.label;
  }
}

function applyEdit(content: ConfigContent, edit: DefaultsEdit): ConfigContent {
  const next = contentOf(content as StageSeed);
  const applyCriterion = (e: CriterionEdit) => {
    const c = next.criteria[e.position - 1];
    if (e.label !== undefined) c.label = e.label.trim();
    if (e.required !== undefined) c.required = e.required;
    if (e.freshnessDays !== undefined) c.freshnessDays = e.freshnessDays;
  };
  switch (edit.kind) {
    case "criterion":
      applyCriterion(edit);
      break;
    case "criteria":
      edit.items.forEach(applyCriterion);
      break;
    case "rule":
      next.decisionRules[edit.key] = { ...next.decisionRules[edit.key], value: edit.value };
      break;
    case "rules":
      for (const [k, v] of Object.entries(edit.values)) next.decisionRules[k] = { ...next.decisionRules[k], value: v };
      break;
    case "sequence":
      next.sequenceTemplate = {
        ...next.sequenceTemplate,
        steps: edit.steps.map((s) => ({ day: s.day, channel: s.channel as Channel, ...(s.optional ? { optional: true } : {}) })),
      };
      break;
  }
  return next;
}

export async function saveDefaults(
  db: Db,
  ctx: ActionContext,
  input: { edit: DefaultsEdit; idempotencyId: string },
): Promise<ActionResult<{ version: number | null }>> {
  const cfg = await readActiveConfig(db, ctx.ws);
  return runAction(db, ctx, {
    name: "settings.defaults.save",
    idempotencyId: input.idempotencyId,
    input: input.edit,
    subject: ctx.ws,
    validate: (e) => validateEdit(cfg, e as DefaultsEdit),
    run: async (tx) => {
      const latest = await readActiveConfig(tx, ctx.ws);
      if (!latest) return { version: null };
      const before = contentOf(latest);
      const after = applyEdit(before, input.edit);
      if (JSON.stringify(before) === JSON.stringify(after)) return { version: latest.version }; // nothing changed
      return { version: await writeConfigVersion(tx, ctx.ws, latest.stage, after, "edit") };
    },
  });
}

/** Undo the last defaults save: the previous version's values come back as a NEW version. */
export async function undoDefaults(
  db: Db,
  ctx: ActionContext,
  input: { idempotencyId: string },
): Promise<ActionResult<{ version: number | null }>> {
  const cfg = await readActiveConfig(db, ctx.ws);
  return runAction(db, ctx, {
    name: "settings.defaults.undo",
    idempotencyId: input.idempotencyId,
    input: cfg?.version ?? 0,
    subject: ctx.ws,
    validate: (v) => (typeof v === "number" && v >= 2 ? true : MESSAGES.nothingToUndo),
    run: async (tx) => {
      const latest = await readActiveConfig(tx, ctx.ws);
      if (!latest || latest.version < 2) return { version: null };
      const older = await readConfigVersion(tx, ctx.ws, latest.stage, latest.version - 1);
      if (!older) return { version: null };
      return { version: await writeConfigVersion(tx, ctx.ws, latest.stage, contentOf(older), "undo") };
    },
  });
}

// --- SETTINGS.plain.toggle ----------------------------------------------------------------------

export async function setPlainLanguage(
  db: Db,
  ctx: ActionContext,
  input: { on: boolean; idempotencyId: string },
): Promise<ActionResult<{ on: boolean }>> {
  return runAction(db, ctx, {
    name: "settings.plain.toggle",
    idempotencyId: input.idempotencyId,
    input: input.on,
    subject: ctx.ws,
    validate: (v) => (typeof v === "boolean" ? true : "Choose on or off."),
    run: async (tx) => {
      const owner = await ownerMembershipId(tx, ctx.ws);
      await tx.query("update user_settings set plain_language = $2 where membership_id = $1", [owner, input.on]);
      return { on: input.on };
    },
  });
}

// --- SETUP.agentcard.ok -------------------------------------------------------------------------

export async function markAgentCardSeen(
  db: Db,
  ctx: ActionContext,
  input: { idempotencyId: string },
): Promise<ActionResult<{ seen: true }>> {
  return runAction(db, ctx, {
    name: "setup.agentcard.ok",
    idempotencyId: input.idempotencyId,
    subject: ctx.ws,
    run: async (tx) => {
      await tx.query(
        "update memberships set agent_card_seen_at = coalesce(agent_card_seen_at, now()) where workspace_id = $1 and role = 'owner' and status <> 'removed'",
        [ctx.ws],
      );
      return { seen: true as const };
    },
  });
}

/** Founder-facing name for a stage (used by previews and the stage chip). */
export const stageName = (s: CompanyStage): string => STAGE_NAMES[s];
