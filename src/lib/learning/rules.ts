/**
 * Stage decision rules (LEARNING §5, STAGE_PLAYBOOKS §7, D543). They run weekly; each fires a
 * prompt on Accounts and in the weekly email, labelled with its source or "our estimate"; none
 * applies itself. Before any "no replies"/low-meetings rule fires, deliverability is checked: if
 * it is not clean the prompt is "Fix sending health first". Thresholds are the values in force on
 * the run day: the newest config version saved before that week's Monday, so an edit applies from
 * next Monday (F-S7-11, LEARNING §6).
 */
import type { PgClient } from "../db/client";
import type { CompanyStage } from "../contracts/stage-config";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import type { Db } from "../db/open";
import preSeed from "../stage/seeds/pre_seed.json";
import seed from "../stage/seeds/seed.json";
import seriesA from "../stage/seeds/series_a_plus.json";

type Reader = Pick<PgClient, "query">;

export interface StageMetrics {
  accountsContacted: number;
  positiveReplies: number;
  replies: number;
  meetingsHeld: number;
  meetingsPer100?: number;
  commitmentsRung2: number;
  interviewsNoNewNeedInARow: number;
  qualified: number;
  won: number;
  opps: number;
  stage1: number;
  coverageShortWeeks: number;
  /** Meetings per 100 accounts by segment id. */
  segments?: Array<{ segmentId: string; accounts: number; meetings: number }>;
}

export interface RulePrompt {
  ruleKey: string;
  stage: CompanyStage;
  message: string;
  /** Plain label: "our estimate" for judgment thresholds, else the threshold's source. */
  source: string;
  /** Deliverability not clean: the prompt is "Fix sending health first". */
  fixSendingFirst: boolean;
  /** Buttons the founder can press (RULE.prompt.act). */
  choices: string[];
  threshold: { key: string; value: number } | null;
}

export type Thresholds = Record<string, { value: number; isJudgment: boolean }>;

const SEEDS: Record<CompanyStage, Thresholds> = {
  pre_seed: preSeed.decisionRules as Thresholds,
  seed: seed.decisionRules as Thresholds,
  series_a_plus: seriesA.decisionRules as Thresholds,
};

const per100 = (n: number, of: number) => (of > 0 ? (100 * n) / of : 0);
const sourceOf = (t: { isJudgment: boolean } | undefined) => (t && !t.isJudgment ? "your setting" : "our estimate");

export function evaluateStageRules(input: {
  stage: CompanyStage;
  metrics: StageMetrics;
  thresholds?: Thresholds;
  deliverabilityClean: boolean | null;
}): RulePrompt[] {
  const t = { ...SEEDS[input.stage], ...(input.thresholds ?? {}) };
  const m = input.metrics;
  const clean = input.deliverabilityClean === true;
  const out: RulePrompt[] = [];
  const push = (ruleKey: string, key: string | null, message: string, choices: string[], needsDeliverability: boolean) => {
    const th = key ? t[key] : undefined;
    out.push({
      ruleKey,
      stage: input.stage,
      message: needsDeliverability && !clean ? "Fix sending health first" : message,
      source: sourceOf(th),
      fixSendingFirst: needsDeliverability && !clean,
      choices: needsDeliverability && !clean ? ["Got it"] : choices,
      threshold: key && th ? { key, value: th.value } : null,
    });
  };

  if (input.stage === "pre_seed") {
    const reframe = t.reframe_after_accounts?.value ?? 80;
    const kill = t.kill_after_accounts?.value ?? 400;
    if (m.accountsContacted >= kill && m.replies === 0) {
      push("pre_seed_kill", "kill_after_accounts", "Kill or rewrite the hypothesis", ["Kill", "Rewrite"], true);
    } else if (m.accountsContacted >= reframe && m.positiveReplies === 0) {
      push("pre_seed_reframe", "reframe_after_accounts", "Keep, reframe or kill the hypothesis", ["Keep", "Reframe", "Kill"], true);
    }
    if (m.meetingsHeld > 0 && m.commitmentsRung2 > 0) push("pre_seed_keep", null, "Keep, and ask for the next commitment", ["Got it"], false);
    if (m.interviewsNoNewNeedInARow >= (t.stop_interviewing_no_new_need?.value ?? 3)) {
      push("pre_seed_stop_interviews", "stop_interviewing_no_new_need", "Stop interviewing; write it up", ["Got it"], false);
    }
  } else if (input.stage === "seed") {
    const after = t.change_after_accounts?.value ?? 200;
    const min = t.min_meetings_per_100?.value ?? 2;
    const rate = m.meetingsPer100 ?? per100(m.meetingsHeld, m.accountsContacted);
    if (m.accountsContacted >= after && rate < min) {
      push("seed_low_meetings", "min_meetings_per_100", "Change segment or angle, not wording", ["Change segment", "Change angle"], true);
    }
    const segs = (m.segments ?? []).filter((s) => s.accounts >= 20);
    if (segs.length >= 2) {
      const rates = segs.map((s) => per100(s.meetings, s.accounts)).sort((a, b) => b - a);
      const mult = t.segment_shift_multiple?.value ?? 2;
      if (rates[1] > 0 && rates[0] >= mult * rates[1]) {
        push("seed_shift_segment", "segment_shift_multiple", `Shift ${t.segment_shift_volume_pct?.value ?? 70}% of volume to the best segment, within your caps`, ["Shift", "Not now"], false);
      }
    }
    if (m.meetingsHeld >= 10 && per100(m.qualified, m.meetingsHeld) < (t.min_held_to_qualified_pct?.value ?? 40)) {
      push("seed_tighten_icp", "min_held_to_qualified_pct", "Tighten the ICP", ["Tighten", "Not now"], false);
    }
    if (m.opps >= (t.narrative_after_opps?.value ?? 10) && per100(m.won, m.opps) < (t.min_qualified_to_won_pct?.value ?? 15)) {
      push("seed_fix_narrative", "min_qualified_to_won_pct", "Fix narrative and proof", ["Got it"], false);
    }
  } else {
    if (m.coverageShortWeeks >= (t.coverage_short_weeks?.value ?? 2)) {
      push("a_coverage_short", "coverage_short_weeks", "Pull from the watch list, not more sends", ["Got it"], false);
    }
    if (m.meetingsHeld >= 10 && per100(m.stage1, m.meetingsHeld) < (t.min_held_to_stage1_pct?.value ?? 40)) {
      push("a_tighten_icp", "min_held_to_stage1_pct", "Tighten the ICP", ["Tighten", "Not now"], false);
    }
  }
  return out;
}

/** The thresholds in force at `weekStartMs`: the newest config version saved before it (D543). */
export async function thresholdsInForce(db: Reader, ws: string, stage: CompanyStage, weekStartMs: number): Promise<Thresholds> {
  const r = await db.query<{ decision_rules: Thresholds }>(
    `select decision_rules from agent_configs
      where workspace_id = $1 and stage = $2 and created_at < to_timestamp($3::double precision / 1000)
      order by version desc limit 1`,
    [ws, stage, weekStartMs],
  );
  if (r.rows.length) return { ...SEEDS[stage], ...r.rows[0].decision_rules };
  const first = await db.query<{ decision_rules: Thresholds }>(
    "select decision_rules from agent_configs where workspace_id = $1 and stage = $2 order by version asc limit 1",
    [ws, stage],
  );
  return { ...SEEDS[stage], ...(first.rows[0]?.decision_rules ?? {}) };
}

/** RULE.prompt.act: records the founder's choice on a decision-rule prompt. Applies nothing by itself. */
export async function actOnRulePrompt(
  db: Db,
  ctx: ActionContext,
  input: { lessonId: string; choice: string; idempotencyId: string },
): Promise<ActionResult<{ status: string }>> {
  return runAction(db, ctx, {
    name: "rule.prompt.act",
    idempotencyId: input.idempotencyId,
    input,
    subject: input.lessonId,
    validate: (i) => {
      const x = i as { choice?: unknown };
      return typeof x.choice === "string" && x.choice.length > 0 && x.choice.length <= 40 ? true : "Pick one of the choices.";
    },
    run: async (tx) => {
      const r = await tx.query<{ id: string }>(
        "update lessons set status = 'acted' where workspace_id = $1 and id::text = $2 and kind = 'rule_prompt' and status = 'proposed' returning id",
        [ctx.ws, input.lessonId],
      );
      if (!r.rows.length) return { status: "unchanged" };
      await tx.query(
        "insert into lesson_decisions (workspace_id, lesson_id, decision, actor_kind, actor_id, choice) values ($1, $2, 'act', 'user', $3, $4)",
        [ctx.ws, r.rows[0].id, ctx.actorId ?? null, input.choice],
      );
      return { status: "acted" };
    },
  });
}
