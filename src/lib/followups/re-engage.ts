/**
 * Re-engagement (F-S5-11, GC-C5, D594): a closed-lost account, or one whose sequence finished,
 * returns to watch only on a new dated signal published at least 90 days after the end, never when
 * everyone there opted out. The not-now window (followups/recontact) is a separate check and both
 * must pass. The database guard checks the same 90-day rule again (accounts.ended_at/trigger_at).
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { accountSuppressed, FOLLOWUP_DAY_MS, datedSignals, insertTaskOnce, ts, type Q } from "./common";
import { checkRecontact } from "./recontact";

export const REENGAGE_DAYS = 90;

export const REENGAGE_MESSAGES = {
  account: "We couldn't find that account.",
  notEnded: "Only a closed-lost account or a finished sequence can be re-engaged.",
  suppressed: "Everyone there opted out (on your do-not-contact list), so it is never re-engaged.",
  noSignal: `Re-engage needs a new dated signal (news, hiring, funding or a launch) at least ${REENGAGE_DAYS} days after it ended.`,
} as const;

/** When the account's outreach ended: the latest loss, or the last send of a finished sequence. */
export async function endedAtMs(q: Q, accountId: string): Promise<{ how: "lost" | "ended"; atMs: number } | null> {
  const a = await q.query<{ status: string }>("select status from accounts where id = $1", [accountId]);
  const status = a.rows[0]?.status;
  if (!status) return null;
  if (status === "lost") {
    const h = await q.query<{ ms: number | null }>(
      `select (extract(epoch from max(at)) * 1000)::float8 as ms from account_status_history where account_id = $1 and "to" = 'lost'`,
      [accountId],
    );
    const ms = h.rows[0]?.ms;
    return ms == null ? null : { how: "lost", atMs: Number(ms) };
  }
  const ended = await q.query<{ ms: number | null; open: number }>(
    `select (extract(epoch from max(st.sent_at)) * 1000)::float8 as ms,
            (select count(*)::int from sequences s2 where s2.account_id = $1 and s2.status not in ('ended','superseded','cancelled')) as open
       from sequences s join sequence_steps st on st.sequence_id = s.id
      where s.account_id = $1 and s.status = 'ended'`,
    [accountId],
  );
  const row = ended.rows[0];
  if (status !== "in_sequence" || row?.ms == null || Number(row.open) > 0) return null;
  return { how: "ended", atMs: Number(row.ms) };
}

class ReengageRefusal extends Error {}

/**
 * REENGAGE.add: back to watch with the signal as the reason, an audit row and a task. Every check
 * reads inside the action's transaction, so a read right after the click sees the result.
 */
export async function reEngage(db: Db, ctx: ActionContext, a: { accountId: string; idempotencyId: string; nowMs: number }): Promise<ActionResult<{ signalSourceId: string; reason: string }>> {
  return runAction(db, ctx, {
    name: "account.reengage",
    idempotencyId: a.idempotencyId,
    subject: a.accountId,
    input: a,
    run: async (tx) => {
      const acct = await tx.query<{ id: string }>("select id from accounts where id::text = $1 and workspace_id = $2 for update", [a.accountId, ctx.ws]);
      if (!acct.rows[0]) throw new ReengageRefusal(REENGAGE_MESSAGES.account);
      if (await accountSuppressed(tx, a.accountId)) throw new ReengageRefusal(REENGAGE_MESSAGES.suppressed);
      const end = await endedAtMs(tx, a.accountId);
      if (!end) throw new ReengageRefusal(REENGAGE_MESSAGES.notEnded);
      // Check 1: the 90-day rule (a dated signal at least 90 days after the end).
      const signals = await datedSignals(tx, a.accountId, end.atMs + REENGAGE_DAYS * FOLLOWUP_DAY_MS - 1, a.nowMs);
      const signal = signals[signals.length - 1];
      if (!signal) throw new ReengageRefusal(REENGAGE_MESSAGES.noSignal);
      // Check 2, separate: an open not-now window (once per window, signal after their reply).
      const window = await checkRecontact(tx, { accountId: a.accountId, nowMs: a.nowMs });
      if (!window.ok) throw new ReengageRefusal(window.reason);
      const reason = `Re-engaged on a new dated signal (${signal.kind}${signal.text ? `: ${signal.text}` : ""})`.slice(0, 300);
      const u = await tx.query<{ id: string }>(
        `update accounts set status = 'watch', status_reason = $2, ended_at = ${ts("$3")}, trigger_at = ${ts("$4")}
          where id = $1 and status in ('lost','in_sequence') returning id`,
        [a.accountId, reason, end.atMs, signal.publishedMs],
      );
      if (!u.rows[0]) throw new ReengageRefusal(REENGAGE_MESSAGES.notEnded);
      await insertTaskOnce(tx, { ws: ctx.ws, kind: "re_engage", accountId: a.accountId, personId: null, dueMs: a.nowMs, sourceRef: `reengage:${a.accountId}:${signal.sourceId}`, note: reason });
      return { signalSourceId: signal.sourceId, reason };
    },
  }).catch((e: unknown) => {
    if (e instanceof ReengageRefusal) return { ok: false as const, code: "invalid" as const, message: e.message };
    throw e;
  });
}
