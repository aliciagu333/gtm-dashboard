/**
 * Today's remaining email cap for queue sizing (D400, GC-B3). One function, so BP-12a can point
 * it at send_counters: until then it is the ramp start (10 per mailbox) minus the emails this
 * workspace has queued or sent today in the founder's time zone. Never below 0, never above 30.
 */
import type { PgClient } from "../db/client";
import { dayKey } from "../send/session";

export const RAMP_START = 10;
export const DAILY_HARD_CAP = 30;

export async function sendCapLeftToday(db: Pick<PgClient, "query">, ws: string, opts: { nowMs: number; zone: string }): Promise<number> {
  const today = dayKey(opts.nowMs, opts.zone);
  const r = await db.query<{ n: number }>(
    `select count(*)::int as n from sends
      where workspace_id = $1 and status in ('queued', 'sending', 'sent', 'send_unknown')
        and to_char(coalesce(sent_at, attempted_at, created_at) at time zone $2, 'YYYY-MM-DD') = $3`,
    [ws, opts.zone, today],
  );
  const used = Number(r.rows[0]?.n ?? 0);
  return Math.max(0, Math.min(DAILY_HARD_CAP, RAMP_START) - used);
}
