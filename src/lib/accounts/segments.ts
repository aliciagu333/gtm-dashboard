// BP-05b: the segment board (F-S2-01) and the pre-seed Keep / Reframe / Kill decision
// (SCREENS_SPEC §5, STAGE_PLAYBOOKS §7, D171).
//
// Pull signals are counts with denominators ("0 replies from 40 accounts"), never a rate or a
// percentage. Replies, meetings and commitments are zero until BP-15/BP-16/BP-17 feed them.
// The pre-seed floor counts the segment's accounts that got a first touch (an in_sequence
// history row, DATA_MODEL §4) against BP-04b's `reframe_after_accounts` stage rule (default 80).
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { readStageRules } from "../stage/config";
import { formatCount } from "../ui/format-number";

export type SegmentState = "active" | "keep" | "reframe" | "killed";
export type SegmentDecision = "keep" | "reframe" | "kill";

export interface Count {
  n: number;
  of: number;
}

export interface SegmentCard {
  segmentId: string;
  hypothesis: string;
  killSignal: string | null;
  keepKillRule: string;
  state: SegmentState;
  stage: string;
  accounts: number;
  firstTouched: number;
  floor: number | null;
  showDecision: boolean;
  counts: { replies: Count; meetings: Count; commitments: Count };
  countLines: string[];
}

const DEFAULT_FLOOR = 80;
const SINGULAR: Record<string, string> = { replies: "reply", meetings: "meeting", commitments: "commitment", accounts: "account" };

/** "0 replies from 40 accounts", numbers in the user's locale, singular nouns for 1. */
export function countLine(n: number, noun: string, of: number, locale = "en-US"): string {
  const word = (k: number, plural: string) => (k === 1 ? (SINGULAR[plural] ?? plural) : plural);
  return `${formatCount(n, locale)} ${word(n, noun)} from ${formatCount(of, locale)} ${word(of, "accounts")}`;
}

async function floorFor(db: Db, ws: string): Promise<number> {
  const rules = await readStageRules(db, ws);
  const v = Number(rules.reframe_after_accounts?.value);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_FLOOR;
}

export async function segmentBoard(db: Db, ws: string, opts: { locale?: string } = {}): Promise<{ stage: string | null; segments: SegmentCard[] }> {
  const w = await db.query<{ stage: string | null }>("select current_stage as stage from workspaces where id = $1", [ws]);
  const current = w.rows[0]?.stage ?? null;
  const r = await db.query<{
    id: string;
    hypothesis: string;
    kill_signal: string | null;
    keep_kill_rule: string;
    state: SegmentState;
    stage: string;
    accounts: number;
    touched: number;
  }>(
    `select s.id, s.hypothesis, s.kill_signal, s.keep_kill_rule, s.state, s.stage,
            (select count(*)::int from accounts a where a.segment_id = s.id) as accounts,
            (select count(distinct h.account_id)::int
               from account_status_history h join accounts a on a.id = h.account_id
              where a.segment_id = s.id and h."to" = 'in_sequence') as touched
       from segments s
      where s.workspace_id = $1
      order by s.created_at, s.id`,
    [ws],
  );
  const preSeed = current === "pre_seed";
  const floor = preSeed ? await floorFor(db, ws) : null;
  const locale = opts.locale ?? "en-US";
  const segments = r.rows.map((s): SegmentCard => {
    const accounts = Number(s.accounts);
    const touched = Number(s.touched);
    const counts = { replies: { n: 0, of: accounts }, meetings: { n: 0, of: accounts }, commitments: { n: 0, of: accounts } };
    return {
      segmentId: s.id,
      hypothesis: s.hypothesis,
      killSignal: s.kill_signal,
      keepKillRule: s.keep_kill_rule,
      state: s.state,
      stage: s.stage,
      accounts,
      firstTouched: touched,
      floor,
      showDecision: preSeed && floor != null && touched >= floor && s.state === "active",
      counts,
      countLines: [
        countLine(counts.replies.n, "replies", accounts, locale),
        countLine(counts.meetings.n, "meetings", accounts, locale),
        countLine(counts.commitments.n, "commitments", accounts, locale),
      ],
    };
  });
  return { stage: current, segments };
}

class Refused extends Error {}

const STATE_FOR: Record<SegmentDecision, SegmentState> = { keep: "keep", reframe: "reframe", kill: "killed" };
const NOT_YET = "Keep, Reframe and Kill open once enough accounts got a first message.";

/**
 * Keep / Reframe / Kill a pre-seed segment, past the floor only. The action refuses it (not
 * just the screen hiding it): before the floor, at another stage, or for a segment already
 * decided. Owner and Admin in the map; v1 runs Owner only (D118, BP-32 adds Admin).
 */
export async function decideSegment(
  db: Db,
  ctx: ActionContext,
  input: { segmentId: string; decision: SegmentDecision; idempotencyId: string },
): Promise<ActionResult<{ segmentId: string; from: SegmentState; to: SegmentState }>> {
  const to = STATE_FOR[input.decision];
  // Read outside the transaction: the browser database has one connection.
  const floor = await floorFor(db, ctx.ws);
  try {
    return await runAction(db, ctx, {
      name: "segment.decide",
      idempotencyId: input.idempotencyId,
      input,
      subject: input.segmentId,
      validate: () => (to ? true : "Choose Keep, Reframe or Kill."),
      run: async (tx) => {
        const s = await tx.query<{ state: SegmentState; stage: string; ws_stage: string | null; touched: number }>(
          `select s.state, s.stage, w.current_stage as ws_stage,
                  (select count(distinct h.account_id)::int
                     from account_status_history h join accounts a on a.id = h.account_id
                    where a.segment_id = s.id and h."to" = 'in_sequence') as touched
             from segments s join workspaces w on w.id = s.workspace_id
            where s.id = $1 and s.workspace_id = $2
            for update of s`,
          [input.segmentId, ctx.ws],
        );
        const row = s.rows[0];
        if (!row) throw new Refused("That customer type no longer exists.");
        if (row.ws_stage !== "pre_seed" || row.stage !== "pre_seed") throw new Refused("Keep, Reframe and Kill are for pre-seed hypotheses.");
        if (row.state !== "active") throw new Refused("This customer type is already decided. Undo it first.");
        if (Number(row.touched) < floor) throw new Refused(NOT_YET);
        await tx.query("update segments set state = $2 where id = $1", [input.segmentId, to]);
        return { segmentId: input.segmentId, from: row.state, to };
      },
    });
  } catch (e) {
    if (e instanceof Refused) return { ok: false, code: "invalid", message: e.message };
    throw e;
  }
}

/** Undo a decision: the segment goes back to the state it had before (active by default). */
export async function undoSegmentDecision(
  db: Db,
  ctx: ActionContext,
  input: { segmentId: string; idempotencyId: string; previous?: SegmentState },
): Promise<ActionResult<{ segmentId: string; to: SegmentState }>> {
  const back = input.previous ?? "active";
  try {
    return await runAction(db, ctx, {
      name: "segment.decide.undo",
      idempotencyId: input.idempotencyId,
      input,
      subject: input.segmentId,
      validate: () => (["active", "keep", "reframe", "killed"].includes(back) ? true : "That state isn't valid."),
      run: async (tx) => {
        const r = await tx.query("update segments set state = $3 where id = $1 and workspace_id = $2 returning id", [input.segmentId, ctx.ws, back]);
        if (r.rows.length === 0) throw new Refused("That customer type no longer exists.");
        return { segmentId: input.segmentId, to: back };
      },
    });
  } catch (e) {
    if (e instanceof Refused) return { ok: false, code: "invalid", message: e.message };
    throw e;
  }
}
