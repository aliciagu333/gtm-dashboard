// Contract CT-1/stage-config (D184): a read-only view of the workspace's active stage config
// that BP-04b builds (agent_configs, icp_rubrics, icp_criteria; DATA_MODEL §3b) at
// src/lib/stage/config.ts. Read by BP-05a (rubric engine, researcher budgets), BP-05b, BP-07,
// BP-08, BP-18 and BP-19. Stage defaults are data, never code (BP-04b critical rule); this
// view is what consumers may rely on. Slip-flag thresholds live in stage_rules, not here.

/** DATA_MODEL §2 company_stage. */
export type CompanyStage = "pre_seed" | "seed" | "series_a_plus";

export interface RubricCriterionView {
  /** 1 to 10, unique within the rubric. */
  position: number;
  label: string;
  required: boolean;
  /** Freshness window in days (icp_criteria.freshness_days); a check older than this is unknown. */
  freshnessDays: number;
}

export interface StageConfigView {
  stage: CompanyStage;
  /** agent_configs.version for this stage; every saved edit or switch makes a new version. */
  version: number;
  /** Exactly 10 criteria, sorted by position. */
  criteria: readonly RubricCriterionView[];
  /** AGENTS §4 search / fetch budget per account for this stage (defaults 8/20, 6/15, 8/25). */
  searchBudget: number;
  fetchBudget: number;
}

export interface StageConfigReader {
  /** The active config, or null before the founder has answered setup step 3. */
  active(ws: string): Promise<StageConfigView | null>;
}
