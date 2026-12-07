/**
 * Stage seed data (BP-04b, F-S1-05). Stage defaults are data, never code: the three seed
 * files in ./seeds are copied from STAGE_PLAYBOOKS §2 (criteria), §5 (sequence), §7 (decision
 * rules) and AGENTS §4 (required criteria, search / fetch budgets), and a test checks them
 * against the doc (KPI "Stage defaults that differ from STAGE_PLAYBOOKS: 0"). Freshness
 * windows the doc does not state are our estimate. The locked items are exactly the §9
 * "Locked (all stages)" column; locked rule keys are shown fixed and never saved.
 */
import type { CompanyStage } from "../contracts/stage-config";
import preSeed from "./seeds/pre_seed.json";
import seed from "./seeds/seed.json";
import seriesA from "./seeds/series_a_plus.json";
import locked from "./seeds/locked.json";

export type { CompanyStage };
export const STAGES: readonly CompanyStage[] = ["pre_seed", "seed", "series_a_plus"];

export type Channel = "email" | "linkedin_connect_note" | "linkedin_message";
export const CHANNELS: readonly Channel[] = ["email", "linkedin_connect_note", "linkedin_message"];

export interface SeedCriterion {
  position: number;
  label: string;
  required: boolean;
  freshnessDays: number;
}

export interface SequenceStep {
  day: number;
  channel: Channel;
  optional?: boolean;
}

export interface SequenceTemplate {
  /** Series A+: several contacts per account, staggered. */
  contacts?: { min: number; max: number };
  /** Seed: the second contact starts on this day or later. */
  secondContactFromDay?: number;
  staggered?: boolean;
  steps: SequenceStep[];
}

export interface DecisionRule {
  value: number;
  /** Every §7 threshold is a judgment call: shown as "our estimate". */
  isJudgment: boolean;
}

export interface StageSeed {
  criteria: SeedCriterion[];
  sequenceTemplate: SequenceTemplate;
  decisionRules: Record<string, DecisionRule>;
  budgets: { search: number; fetch: number };
}

function asSeed(raw: unknown): StageSeed {
  const r = raw as StageSeed;
  return { criteria: r.criteria, sequenceTemplate: r.sequenceTemplate, decisionRules: r.decisionRules, budgets: r.budgets };
}

export const STAGE_SEEDS: Record<CompanyStage, StageSeed> = {
  pre_seed: asSeed(preSeed),
  seed: asSeed(seed),
  series_a_plus: asSeed(seriesA),
};

/** STAGE_PLAYBOOKS §9 "Locked (all stages)", by area. */
export const LOCKED: Record<string, string> = { ...(locked.areas as Record<string, string>) };

/** Rule keys that are locked (§9 Volume): shown fixed, never saved. */
export const LOCKED_RULES: Record<string, { value: number; label: string }> = { ...locked.rules };
export const LOCKED_KEYS: readonly string[] = Object.keys(LOCKED_RULES);

/** Slip-flag keys (D168): they follow the sales cycle, and editing them is BP-27's. */
export const SLIP_KEYS = ["slip_no_next_step_days", "slip_no_meeting_days", "slip_close_date_moves"] as const;
export type SlipKey = (typeof SLIP_KEYS)[number];

export type SalesCycle = "lt_1m" | "1_3m" | "3_6m" | "6m_plus";
export const SALES_CYCLES: readonly SalesCycle[] = ["lt_1m", "1_3m", "3_6m", "6m_plus"];

/** The prompt's sales-cycle table (D168): days / days / times; all our estimate. */
export const SLIP_DEFAULTS: Record<SalesCycle, Record<SlipKey, number>> = {
  lt_1m: { slip_no_next_step_days: 4, slip_no_meeting_days: 7, slip_close_date_moves: 1 },
  "1_3m": { slip_no_next_step_days: 5, slip_no_meeting_days: 10, slip_close_date_moves: 1 },
  "3_6m": { slip_no_next_step_days: 7, slip_no_meeting_days: 14, slip_close_date_moves: 2 },
  "6m_plus": { slip_no_next_step_days: 10, slip_no_meeting_days: 21, slip_close_date_moves: 2 },
};

export type Traction = "no_customers" | "customers_1_30" | "repeatable";
/** SCREENS_SPEC §2 step 3: the traction answer maps one-to-one to a stage. */
export const TRACTION_STAGE: Record<Traction, CompanyStage> = {
  no_customers: "pre_seed",
  customers_1_30: "seed",
  repeatable: "series_a_plus",
};

/** Founder-facing words for the decision-rule keys (shown with "our estimate"). */
export const RULE_LABELS: Record<string, string> = {
  reframe_after_accounts: "Rethink the angle after this many accounts with no positive reply",
  kill_after_accounts: "Drop the idea after this many accounts with no reply",
  stop_interviewing_no_new_need: "Stop interviewing after this many calls in a row with no new need",
  min_meetings_per_100: "Fewest meetings per 100 accounts before changing customer type or angle",
  change_after_accounts: "Accounts to reach before judging meetings per 100",
  min_held_to_qualified_pct: "Held to qualified, lowest share before tightening the criteria (out of 100)",
  min_qualified_to_won_pct: "Qualified to won, lowest share before fixing the story (out of 100)",
  narrative_after_opps: "Opportunities to reach before judging qualified to won",
  segment_shift_multiple: "Times better one customer type must do before shifting volume to it",
  segment_shift_volume_pct: "Share of volume to shift to the better customer type (out of 100)",
  min_held_to_stage1_pct: "Held to first deal stage, lowest share before tightening the criteria (out of 100)",
  coverage_short_weeks: "Weeks of short pipeline before pulling from the watch list",
};

/** STAGE_PLAYBOOKS §1 picker descriptions and names. */
export const STAGE_NAMES: Record<CompanyStage, string> = {
  pre_seed: "Pre-seed",
  seed: "Seed",
  series_a_plus: "Series A+",
};
export const STAGE_DESCRIPTIONS: Record<CompanyStage, string> = {
  pre_seed: "Before product-market fit. Still learning which problem and buyer are real.",
  seed: "First 5–30 customers. Finding the pattern that repeats.",
  series_a_plus: "Proven motion. Scaling pipeline from a defined segment.",
};

export const CHANNEL_NAMES: Record<Channel, string> = {
  email: "Email",
  linkedin_connect_note: "LinkedIn connect note",
  linkedin_message: "LinkedIn message",
};
