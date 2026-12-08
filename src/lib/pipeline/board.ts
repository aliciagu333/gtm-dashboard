/**
 * The pipeline board (BP-18, F-S6-07, F-S6-08): deals by stage with slip flags that name their
 * reason, one-action moves (menu or keyboard; dragging is never needed, UI-76), close with a reason,
 * and the close date (each move counted). Every change goes through the action wrapper.
 *
 * Slip flags (F-S6-08), thresholds from stage_rules (BP-04b, set by the sales-cycle answer, F-S1-13):
 * - "No dated next step for {n} days": no future meeting and no confirmed next-step date ahead,
 *   for longer than slip_no_next_step_days since the deal's last activity;
 * - "No meeting for {n} days": no meeting in the last slip_no_meeting_days and none scheduled;
 * - "Close date moved {n} times": close_date_changes at or above slip_close_date_moves.
 * A scheduled meeting (booked or rescheduled, JOB-20) is activity: such a deal is never flagged.
 */
import type { Db } from "../db/open";
import type { ActionContext, ActionResult } from "../db/action";
import { runAction } from "../db/action";
import { provider, NotBuiltError } from "../contracts/providers";
import { isoAt } from "../clock";
import { readStageRules } from "../stage/config";
import { SLIP_DEFAULTS } from "../stage/seed";

export const OPEN_STAGES = ["discovery", "qualified", "evaluation", "proposal"] as const;
export type OpenStage = (typeof OPEN_STAGES)[number];
export const DEAL_STAGE_LABELS: Readonly<Record<string, string>> = {
  discovery: "Discovery",
  qualified: "Qualified",
  evaluation: "Evaluation",
  proposal: "Proposal",
  won: "Won",
  lost: "Lost",
};
export const LOST_REASONS = {
  no_budget: "No budget",
  no_need: "No real need",
  bad_timing: "Bad timing",
  chose_other: "Chose another option",
  no_decision: "No decision",
  not_a_fit: "Not a fit",
  other: "Other",
} as const;
export const WON_REASONS = {
  clear_value: "Clear value for them",
  price_fit: "The price fit",
  champion: "A strong champion",
  speed: "We moved fast",
  other: "Other",
} as const;

export const BOARD_MESSAGES = {
  notFound: "That deal isn't in this workspace.",
  closed: "This deal is already closed.",
  sameStage: "The deal is already at that stage.",
  needReason: "Pick a reason to close the deal.",
  badDate: "Pick a close date.",
} as const;

const DAY_MS = 86_400_000;

export type SlipReason = "no_next_step" | "no_meeting" | "close_date_moved";
export interface SlipFlag {
  reason: SlipReason;
  text: string;
}
export interface BoardDeal {
  dealId: string;
  accountId: string;
  company: string;
  stage: string;
  amountEst: number | null;
  closeDate: string | null;
  closeDateChanges: number;
  flags: SlipFlag[];
}
export interface Board {
  counts: Record<string, number>;
  deals: BoardDeal[];
}

export interface SlipThresholds {
  noNextStepDays: number;
  noMeetingDays: number;
  closeDateMoves: number;
}

/** The workspace's slip thresholds (stage_rules), falling back to the 3-6 month cycle defaults. */
export async function slipThresholds(db: Db, ws: string): Promise<SlipThresholds> {
  const rules = await readStageRules(db, ws);
  const d = SLIP_DEFAULTS["3_6m"];
  return {
    noNextStepDays: rules.slip_no_next_step_days?.value ?? d.slip_no_next_step_days,
    noMeetingDays: rules.slip_no_meeting_days?.value ?? d.slip_no_meeting_days,
    closeDateMoves: rules.slip_close_date_moves?.value ?? d.slip_close_date_moves,
  };
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export async function loadBoard(db: Db, ws: string, o: { nowMs: number; stage?: string | null }): Promise<Board> {
  const t = await slipThresholds(db, ws);
  const r = await db.query<{
    id: string; account_id: string; company: string; stage: string; amount_est: string | null; close_date: string | null; close_date_changes: number;
    activity_ms: number; scheduled: boolean; last_meeting_ms: number | null; next_step_ahead: boolean;
  }>(
    `select d.id, d.account_id, a.name as company, d.stage, d.amount_est::text, d.close_date::text, d.close_date_changes,
            (extract(epoch from coalesce(d.last_activity_at, d.created_at)) * 1000)::bigint as activity_ms,
            exists (select 1 from meetings m where m.account_id = d.account_id and m.status in ('booked','rescheduled')
                     and m.starts_at > to_timestamp($2::double precision / 1000)) as scheduled,
            (select (extract(epoch from max(m.starts_at)) * 1000)::bigint from meetings m
              where m.account_id = d.account_id and m.status in ('held','outcome_confirmed','booked','rescheduled')
                and m.starts_at <= to_timestamp($2::double precision / 1000)) as last_meeting_ms,
            exists (select 1 from meeting_outcomes o join meetings m on m.id = o.meeting_id
                     where m.account_id = d.account_id and o.confirmed and o.next_step_date >= (to_timestamp($2::double precision / 1000))::date) as next_step_ahead
       from deals d join accounts a on a.id = d.account_id
      where d.workspace_id = $1
      order by d.created_at, d.id`,
    [ws, o.nowMs],
  );
  const counts: Record<string, number> = {};
  const deals: BoardDeal[] = [];
  for (const d of r.rows) {
    counts[d.stage] = (counts[d.stage] ?? 0) + 1;
    const flags: SlipFlag[] = [];
    const open = (OPEN_STAGES as readonly string[]).includes(d.stage);
    if (open && !d.scheduled) {
      const since = Math.floor((o.nowMs - Number(d.activity_ms)) / DAY_MS);
      if (!d.next_step_ahead && since > t.noNextStepDays) flags.push({ reason: "no_next_step", text: `No dated next step for ${since} days` });
      const lastMeeting = d.last_meeting_ms === null ? Number(d.activity_ms) : Number(d.last_meeting_ms);
      const noMeet = Math.floor((o.nowMs - lastMeeting) / DAY_MS);
      if (noMeet > t.noMeetingDays) flags.push({ reason: "no_meeting", text: `No meeting for ${noMeet} days` });
    }
    if (open && d.close_date_changes >= t.closeDateMoves && d.close_date_changes > 0)
      flags.push({ reason: "close_date_moved", text: `Close date moved ${plural(Number(d.close_date_changes), "time")}` });
    if (o.stage && d.stage !== o.stage) continue;
    deals.push({
      dealId: d.id,
      accountId: d.account_id,
      company: d.company,
      stage: d.stage,
      amountEst: d.amount_est === null ? null : Number(d.amount_est),
      closeDate: d.close_date,
      closeDateChanges: Number(d.close_date_changes),
      flags,
    });
  }
  // Stalled first, then by stage order (SCREENS_SPEC §5 "stalled first, named reasons").
  const order = (s: string) => ["discovery", "qualified", "evaluation", "proposal", "won", "lost"].indexOf(s);
  deals.sort((a, b) => Number(b.flags.length > 0) - Number(a.flags.length > 0) || order(a.stage) - order(b.stage));
  return { counts, deals };
}

/** Today's "Deals that need attention": stalled deals only, at most 3, each with one action. */
export async function dealsNeedingAttention(db: Db, ws: string, nowMs: number): Promise<Array<{ dealId: string; company: string; stage: string; reason: string; link: string }>> {
  const b = await loadBoard(db, ws, { nowMs });
  return b.deals
    .filter((d) => d.flags.length > 0)
    .slice(0, 3)
    .map((d) => ({ dealId: d.dealId, company: d.company, stage: DEAL_STAGE_LABELS[d.stage] ?? d.stage, reason: d.flags[0].text, link: `/meetings?view=pipeline&id=${d.dealId}` }));
}

async function learn(ws: string, type: "lost" | "won" | "qualified", accountId: string, data: Record<string, string | number | boolean | null>, nowMs: number): Promise<void> {
  try {
    await provider("events-append").append(ws, { type, accountId, personId: null, actor: "user", data, occurredAt: isoAt(nowMs) });
  } catch (err) {
    if (!(err instanceof NotBuiltError)) throw err;
  }
}

/** PIPE.move: an open deal to another open stage (menu or keyboard). Returns the previous stage for Undo. */
export async function moveDeal(db: Db, ctx: ActionContext, input: { dealId: string; stage: string; nowMs: number; idempotencyId?: string }): Promise<ActionResult<{ from: string; to: string }>> {
  const cur = (await db.query<{ stage: string; account_id: string }>("select stage, account_id from deals where id = $1 and workspace_id = $2", [input.dealId, ctx.ws])).rows[0];
  const r = await runAction(db, ctx, {
    name: "pipeline.move",
    idempotencyId: input.idempotencyId ?? `pipeline.move:${input.dealId}:${input.nowMs}`,
    input: { dealId: input.dealId, stage: input.stage },
    subject: input.dealId,
    validate: () => {
      if (!cur) return BOARD_MESSAGES.notFound;
      if (!(OPEN_STAGES as readonly string[]).includes(cur.stage)) return BOARD_MESSAGES.closed;
      if (!(OPEN_STAGES as readonly string[]).includes(input.stage)) return "Pick a stage.";
      if (cur.stage === input.stage) return BOARD_MESSAGES.sameStage;
      return true;
    },
    run: async (tx) => {
      await tx.query("update deals set stage = $2, last_activity_at = to_timestamp($3::double precision / 1000) where id = $1", [input.dealId, input.stage, input.nowMs]);
      return { from: cur.stage, to: input.stage };
    },
  });
  if (r.ok && r.applied && cur && input.stage === "qualified") await learn(ctx.ws, "qualified", cur.account_id, { pipeline_move: true, from: cur.stage }, input.nowMs);
  return r;
}

/** The close date; each change after the first is counted (the "Close date moved" flag). */
export async function setCloseDate(db: Db, ctx: ActionContext, input: { dealId: string; closeDate: string; nowMs: number }): Promise<ActionResult<{ changes: number }>> {
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(input.closeDate) && !Number.isNaN(Date.parse(`${input.closeDate}T00:00:00Z`));
  return runAction(db, ctx, {
    name: "pipeline.close_date",
    idempotencyId: `pipeline.close_date:${input.dealId}:${input.nowMs}`,
    input,
    subject: input.dealId,
    validate: () => (ok ? true : BOARD_MESSAGES.badDate),
    run: async (tx) => {
      const r = await tx.query<{ n: number }>(
        `update deals set close_date_changes = close_date_changes + case when close_date is not null and close_date <> $2::date then 1 else 0 end,
                          close_date = $2::date
          where id = $1 and workspace_id = $3 returning close_date_changes as n`,
        [input.dealId, input.closeDate, ctx.ws],
      );
      if (!r.rows[0]) throw new Error("deal not in this workspace");
      return { changes: Number(r.rows[0].n) };
    },
  });
}

/** PIPE.close: won or lost with a reason; the deal and the account move together (D169). */
export async function closeDeal(
  db: Db,
  ctx: ActionContext,
  input: { dealId: string; outcome: "won" | "lost"; reason: string | null; nowMs: number },
): Promise<ActionResult<{ accountStatus: string }>> {
  const cur = (await db.query<{ stage: string; account_id: string }>("select stage, account_id from deals where id = $1 and workspace_id = $2", [input.dealId, ctx.ws])).rows[0];
  const reasons: Record<string, string> = input.outcome === "won" ? WON_REASONS : LOST_REASONS;
  const r = await runAction(db, ctx, {
    name: input.outcome === "won" ? "pipeline.close.won" : "pipeline.close.lost",
    idempotencyId: `pipeline.close:${input.dealId}`,
    input,
    subject: input.dealId,
    validate: () => {
      if (!cur) return BOARD_MESSAGES.notFound;
      if (!(OPEN_STAGES as readonly string[]).includes(cur.stage)) return BOARD_MESSAGES.closed;
      if (!input.reason || !(input.reason in reasons)) return BOARD_MESSAGES.needReason;
      return true;
    },
    run: async (tx) => {
      await tx.query(
        `update deals set stage = $2, close_reason = $3, lost_reason = case when $2 = 'lost' then $3 else null end,
                          closed_at = to_timestamp($4::double precision / 1000), last_activity_at = to_timestamp($4::double precision / 1000)
          where id = $1`,
        [input.dealId, input.outcome, input.reason, input.nowMs],
      );
      const acc = (await tx.query<{ status: string }>("select status from accounts where id = $1", [cur.account_id])).rows[0];
      if (acc?.status === "opportunity") {
        await tx.query("update accounts set status = $2, status_reason = $3 where id = $1", [cur.account_id, input.outcome, `deal ${input.outcome}: ${input.reason}`]);
        return { accountStatus: input.outcome };
      }
      return { accountStatus: acc?.status ?? "" };
    },
  });
  // Lost reasons feed the seed disqualifier pattern through the learning log (LEARNING §1).
  if (r.ok && r.applied && cur) await learn(ctx.ws, input.outcome, cur.account_id, { close_reason: input.reason, from_stage: cur.stage }, input.nowMs);
  return r;
}
