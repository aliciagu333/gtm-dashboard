/**
 * The edit-rate nudge (F-S3-13a): when accepting drafts as they are keeps rising while edits keep
 * falling over 2+ weeks, the queue suggests checking drafts more closely. "Got it" hides it for
 * 2 weeks (QUEUE.nudge.ok, a seen flag in user_settings).
 */
import type { Db } from "../db/open";
import { toMs } from "./time";
import type { ActionContext } from "../db/action";
import { runAction } from "../db/action";

export const NUDGE_TEXT = "You're accepting more drafts as they are. Keep checking facts before you approve.";
export const NUDGE_HIDE_MS = 14 * 86_400_000;
const WEEK = 7 * 86_400_000;

export interface ReviewRow {
  action: "approve" | "edit" | "skip" | "later" | "reject";
  edited: boolean;
  at: number;
}

/** Weekly accept-as-is share over the last 3 weeks; fires when it rises week on week (2+ weeks). */
export function editRateNudge(rows: ReviewRow[], opts: { nowMs: number; seenUntilMs: number | null }): { show: boolean } {
  if (opts.seenUntilMs !== null && opts.seenUntilMs > opts.nowMs) return { show: false };
  const weeks: Array<{ accept: number; edit: number }> = [0, 1, 2].map(() => ({ accept: 0, edit: 0 }));
  for (const r of rows) {
    const age = opts.nowMs - r.at;
    if (age < 0 || age >= 3 * WEEK) continue;
    const w = 2 - Math.floor(age / WEEK); // 2 = this week
    if (r.action === "approve" && !r.edited) weeks[w].accept++;
    else if (r.action === "edit" || r.edited) weeks[w].edit++;
  }
  if (weeks.some((w) => w.accept + w.edit === 0)) return { show: false };
  const share = weeks.map((w) => w.accept / (w.accept + w.edit));
  const rising = share[1] > share[0] && share[2] > share[1];
  const editsFalling = weeks[1].edit < weeks[0].edit && weeks[2].edit < weeks[1].edit;
  return { show: rising && editsFalling };
}

const OWNER_ROW = `select us.id, us.nudge_seen_until from user_settings us join memberships m on m.id = us.membership_id
                    where m.workspace_id = $1 and m.role = 'owner' order by m.created_at limit 1`;

export async function nudgeSeenUntil(db: Pick<Db, "query">, ws: string): Promise<number | null> {
  const r = await db.query<{ nudge_seen_until: string | Date | null }>(OWNER_ROW, [ws]);
  const v = r.rows[0]?.nudge_seen_until;
  return v ? toMs(v) : null;
}

export async function dismissNudge(db: Db, ctx: ActionContext, input: { nowMs: number }): Promise<{ ok: boolean; message?: string }> {
  const res = await runAction(db, ctx, {
    name: "queue.nudge.ok",
    idempotencyId: `nudge:${crypto.randomUUID()}`,
    run: async (tx) => {
      const row = (await tx.query<{ id: string }>(OWNER_ROW, [ctx.ws])).rows[0];
      if (!row) throw new Error("no settings row for the Owner");
      await tx.query("update user_settings set nudge_seen_until = to_timestamp($2 / 1000.0) where id = $1", [row.id, input.nowMs + NUDGE_HIDE_MS]);
      return null;
    },
  });
  return res.ok ? { ok: true } : { ok: false, message: res.message };
}

/** The nudge's input from review_actions (edited = an edit verdict on the same subject). */
export async function reviewRows(db: Pick<Db, "query">, ws: string, sinceMs: number): Promise<ReviewRow[]> {
  const r = await db.query<{ verdict: ReviewRow["action"]; edited: boolean; at: string | Date }>(
    `select verdict, (edit_diff is not null) as edited, created_at as at from review_actions where workspace_id = $1 and created_at >= to_timestamp($2 / 1000.0)`,
    [ws, sinceMs],
  );
  return r.rows.map((x) => ({ action: x.verdict, edited: x.edited, at: toMs(x.at) }));
}
