/**
 * Read side of the stage config (BP-04b; contract CT-1/stage-config, D184). Reads only, never
 * writes: the active config is the newest agent_configs version for the workspace's current
 * stage, with the 10 criteria of the rubric that version owns. Slip-flag thresholds live in
 * stage_rules (stage null: they follow the sales cycle, not the stage, D168).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import type { CompanyStage, StageConfigReader, StageConfigView } from "../contracts/stage-config";
import type { DecisionRule, SequenceTemplate, SeedCriterion } from "./seed";

type Reader = Pick<PgClient, "query">;

export interface ActiveConfig {
  configId: string;
  stage: CompanyStage;
  version: number;
  criteria: SeedCriterion[];
  sequenceTemplate: SequenceTemplate;
  decisionRules: Record<string, DecisionRule>;
  budgets: { search: number; fetch: number };
  searchBudget: number;
  fetchBudget: number;
}

/** The workspace's current stage, or null before setup step 3 (never a guessed default). */
export async function readCurrentStage(db: Reader, ws: string): Promise<CompanyStage | null> {
  const r = await db.query<{ s: CompanyStage | null }>("select current_stage as s from workspaces where id = $1", [ws]);
  return r.rows[0]?.s ?? null;
}

/** One config version for a stage; the newest when `version` is omitted. */
export async function readConfigVersion(
  db: Reader,
  ws: string,
  stage: CompanyStage,
  version?: number,
): Promise<ActiveConfig | null> {
  const c = await db.query<{
    id: string;
    version: number;
    rubric_id: string;
    budgets: { search: number; fetch: number };
    sequence_template: SequenceTemplate;
    decision_rules: Record<string, DecisionRule>;
  }>(
    `select id, version, rubric_id, budgets, sequence_template, decision_rules
       from agent_configs where workspace_id = $1 and stage = $2 and ($3::int is null or version = $3::int)
      order by version desc limit 1`,
    [ws, stage, version ?? null],
  );
  const row = c.rows[0];
  if (!row) return null;
  const crit = await db.query<{ position: number; label: string; required: boolean; freshness_days: number }>(
    "select position, label, required, freshness_days from icp_criteria where rubric_id = $1 order by position",
    [row.rubric_id],
  );
  const budgets = { search: Number(row.budgets.search), fetch: Number(row.budgets.fetch) };
  return {
    configId: row.id,
    stage,
    version: Number(row.version),
    criteria: crit.rows.map((x) => ({
      position: Number(x.position),
      label: x.label,
      required: x.required,
      freshnessDays: Number(x.freshness_days),
    })),
    sequenceTemplate: row.sequence_template,
    decisionRules: row.decision_rules,
    budgets,
    searchBudget: budgets.search,
    fetchBudget: budgets.fetch,
  };
}

/** The newest config version for one stage (whether or not it is the current stage). */
export function readLatestConfig(db: Reader, ws: string, stage: CompanyStage): Promise<ActiveConfig | null> {
  return readConfigVersion(db, ws, stage);
}

/** The active config (current stage, newest version), or null before setup step 3. */
export async function readActiveConfig(db: Reader, ws: string): Promise<ActiveConfig | null> {
  const stage = await readCurrentStage(db, ws);
  return stage ? readLatestConfig(db, ws, stage) : null;
}

/** Current stage_rules values: the current stage's rules plus the cycle-wide slip rules. */
export async function readStageRules(db: Reader, ws: string): Promise<Record<string, DecisionRule>> {
  const stage = await readCurrentStage(db, ws);
  const r = await db.query<{ key: string; value: string; is_judgment: boolean }>(
    `select key, value::text as value, is_judgment from stage_rules
      where workspace_id = $1 and (stage is null or stage = $2) order by key`,
    [ws, stage],
  );
  const out: Record<string, DecisionRule> = {};
  for (const row of r.rows) out[row.key] = { value: Number(row.value), isJudgment: row.is_judgment };
  return out;
}

/** CT-1/stage-config: the read-only view consumers (BP-05a, BP-05b, BP-07, BP-08, …) rely on. */
export function createStageConfigReader(db: Db | Reader): StageConfigReader {
  return {
    async active(ws: string): Promise<StageConfigView | null> {
      const c = await readActiveConfig(db, ws);
      if (!c) return null;
      return {
        stage: c.stage,
        version: c.version,
        criteria: c.criteria.map((x) => ({ ...x })),
        searchBudget: c.searchBudget,
        fetchBudget: c.fetchBudget,
      };
    },
  };
}
