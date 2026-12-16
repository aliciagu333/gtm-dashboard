// BP-25 Snooze (F-S2-10, D582): until a date or until a new signal. Offered only before approval
// (universe, watch, queued, awaiting_owner); canSend and the sequence state machine are untouched.
// While snoozed, approval is held: approveSequence refuses with code "snoozed" and bulk approve
// holds the account back (HOLD_LABELS.snoozed), BP-25 part 2 (D586).
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export const SNOOZABLE = ["universe", "watch", "queued", "awaiting_owner"] as const;

export type SnoozeUntil = { date: string } | "signal";
export type SnoozeResult =
  | ActionResult<{ message: string }>
  | { ok: false; code: "not_snoozable"; message: string };

export const SNOOZE_MESSAGES = {
  not_snoozable: "Only accounts that are not approved yet can be snoozed.",
  signal: "Snoozed until a new signal",
} as const;

class NotSnoozable extends Error {}

const DAY_FMT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const dayText = (iso: string) => DAY_FMT.format(Date.parse(iso));

export async function snoozeAccount(
  db: Db,
  ctx: ActionContext,
  input: { accountId: string; until: SnoozeUntil; idempotencyId: string; nowMs: number },
): Promise<SnoozeResult> {
  const { accountId, until } = input;
  const date = until === "signal" ? null : until.date;
  if (date !== null && !(Date.parse(date) > input.nowMs)) {
    return { ok: false, code: "invalid", message: "Pick a date in the future." };
  }
  const message = date === null ? SNOOZE_MESSAGES.signal : `Snoozed until ${dayText(date)}`;
  try {
    return await runAction(db, ctx, {
      name: "account.snooze",
      idempotencyId: input.idempotencyId,
      subject: accountId,
      input: { until: date ?? "signal" },
      run: async (tx) => {
        const r = await tx.query(
          `update accounts set snoozed_until = $3::timestamptz, snooze_signal = $4, snoozed_at = to_timestamp($5 / 1000.0)
             where id = $1 and workspace_id = $2 and status = any($6::text[]) returning id`,
          [accountId, ctx.ws, date, date === null, input.nowMs, [...SNOOZABLE]],
        );
        if (r.rows.length === 0) throw new NotSnoozable();
        return { message };
      },
    });
  } catch (e) {
    if (e instanceof NotSnoozable) return { ok: false, code: "not_snoozable", message: SNOOZE_MESSAGES.not_snoozable };
    throw e;
  }
}

/** ACCT.unsnooze: "Bring back now". */
export async function bringBackNow(db: Db, ctx: ActionContext, input: { accountId: string; idempotencyId: string }): Promise<ActionResult<null>> {
  return runAction(db, ctx, {
    name: "account.unsnooze",
    idempotencyId: input.idempotencyId,
    subject: input.accountId,
    run: async (tx) => {
      await tx.query(
        "update accounts set snoozed_until = null, snooze_signal = false, snoozed_at = null, snooze_fired = null where id = $1 and workspace_id = $2",
        [input.accountId, ctx.ws],
      );
      return null;
    },
  });
}

export interface WokenAccount {
  accountId: string;
  reason: "date" | "signal";
  text: string;
}

/**
 * Runs at every open and after each refresh: a snooze whose date passed (even while the app was
 * closed) or whose signal fired returns the account once, with the reason. System action: the
 * wake is written straight to the row (no founder action), and the account simply rejoins its list.
 */
export async function wakeSnoozed(db: Db, ws: string, opts: { nowMs: number }): Promise<WokenAccount[]> {
  if (db.readOnly) return [];
  // Read first: an open with nothing due writes nothing, so it costs no IndexedDB flush (UI-92, D219).
  const any = await db.query(
    `select 1 from accounts
      where workspace_id = $1
        and ((not snooze_signal and snoozed_until is not null and snoozed_until <= to_timestamp($2 / 1000.0))
             or (snooze_signal and snooze_fired is not null))
      limit 1`,
    [ws, opts.nowMs],
  );
  if (any.rows.length === 0) return [];
  const w = await db.writeInfra(`snooze.wake:${ws}:${crypto.randomUUID()}`, (tx) =>
    tx.query<{ id: string; reason: "date" | "signal"; name: string | null; domain_norm: string }>(
    `with due as (
        select id, case when snooze_signal then 'signal' else 'date' end as reason
          from accounts
         where workspace_id = $1
           and ((not snooze_signal and snoozed_until is not null and snoozed_until <= to_timestamp($2 / 1000.0))
                or (snooze_signal and snooze_fired is not null))
         for update
      )
      update accounts a set snoozed_until = null, snooze_signal = false, snoozed_at = null, snooze_fired = null
        from due where a.id = due.id
      returning a.id, due.reason, a.name, a.domain_norm`,
    [ws, opts.nowMs],
    ),
  );
  return (w.result?.rows ?? []).map((row) => {
    const who = row.name || row.domain_norm;
    return {
      accountId: row.id,
      reason: row.reason,
      text: row.reason === "date" ? `${who} is back: its snooze date passed.` : `${who} is back: a new signal arrived.`,
    };
  });
}
