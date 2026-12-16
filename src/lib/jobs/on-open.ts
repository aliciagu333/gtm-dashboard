/**
 * Jobs that run when the app opens, before any send job (JOB-44, D594). Jobs run only while the
 * app is open: anything that came due while the laptop was closed (a no-show at 3 am) is caught
 * up here first, so its task exists before the send loop's first tick. Returns the job kinds in
 * the order they ran. Never sends.
 */
import type { Db } from "../db/open";
import { NO_SHOW_SCAN_JOB, runNoShowScan } from "../followups/no-show";

export const ON_OPEN_JOBS = [NO_SHOW_SCAN_JOB] as const;

export async function runOnOpen(db: Db, a: { ws: string; nowMs: number; zone: string }): Promise<{ ran: string[] }> {
  const ran: string[] = [];
  await runNoShowScan(db, { ws: a.ws, nowMs: a.nowMs, founderZone: a.zone });
  ran.push(NO_SHOW_SCAN_JOB);
  return { ran };
}
