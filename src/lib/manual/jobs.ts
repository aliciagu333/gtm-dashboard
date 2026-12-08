/**
 * The manual path's daily job (GC-D7, JOB-43): moves approved emails that are due to "Copy
 * email" and writes a heartbeat, so if it stops running the health line shows Stopped and the
 * watchdog records an alert. BP-13 (GC-D7): it also opens one "Did anyone reply or ask you to
 * stop?" question per item sent by hand; Copy waits for that account until each is answered on Today.
 */
import type { Db } from "../db/open";
import { beat } from "../jobs/health";
import { openManualReplyChecks, refreshManualQueue, replyCheckOpen } from "./actions";

export const MANUAL_REPLY_CHECK_KIND = "manual_reply_check";
/** Once a day (Today also refreshes on open). */
export const MANUAL_REPLY_CHECK_PERIOD_MS = 24 * 60 * 60 * 1000;

export async function runManualReplyCheckJob(
  db: Db,
  a: { ws: string; nowMs: number },
): Promise<{ moved: number; opened: number; replyCheckOpen: boolean }> {
  const moved = await refreshManualQueue(db, a);
  // BP-13 (GC-D7): one "Did anyone reply or ask you to stop?" question per item sent by hand.
  const opened = await openManualReplyChecks(db, a);
  const open = await replyCheckOpen(db, a);
  await beat(db, { ws: a.ws, kind: MANUAL_REPLY_CHECK_KIND, periodMs: MANUAL_REPLY_CHECK_PERIOD_MS, nowMs: a.nowMs });
  return { moved, opened, replyCheckOpen: open };
}
