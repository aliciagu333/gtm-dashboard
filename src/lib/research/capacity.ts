/**
 * Queue capacity (BP-25, F-S2-17, AGENTS §3): new accounts a day = mailbox cap ÷ (emails per
 * account × contacts), and the active queue holds at most 2–4 weeks of sends (5 send days a week).
 */
import type { Db } from "../db/open";

export interface CapacityInput {
  mailboxCap: number;
  emailsPerAccount: number;
  contactsPerAccount: number;
}

export const SEND_DAYS_PER_WEEK = 5;
export const QUEUE_WEEKS_MIN = 2;
export const QUEUE_WEEKS_MAX = 4;

export function dailyNewAccounts(c: CapacityInput): number {
  const perAccount = c.emailsPerAccount * c.contactsPerAccount;
  if (!(perAccount > 0) || !(c.mailboxCap > 0)) return 0;
  return c.mailboxCap / perAccount;
}

export function maxActiveQueue(c: CapacityInput & { weeks: number }): number {
  const weeks = Math.min(QUEUE_WEEKS_MAX, Math.max(QUEUE_WEEKS_MIN, Number.isFinite(c.weeks) ? c.weeks : QUEUE_WEEKS_MAX));
  return Math.floor(dailyNewAccounts(c) * SEND_DAYS_PER_WEEK * weeks + 1e-9);
}

/** Room left in the active queue: the 4-week maximum minus queued and awaiting_owner accounts. */
export async function queueRoom(db: Db, ws: string, c: CapacityInput & { weeks?: number }): Promise<number> {
  const r = await db.query<{ n: number }>(
    "select count(*)::int as n from accounts where workspace_id = $1 and status in ('queued', 'awaiting_owner')",
    [ws],
  );
  return Math.max(0, maxActiveQueue({ ...c, weeks: c.weeks ?? QUEUE_WEEKS_MAX }) - r.rows[0].n);
}
