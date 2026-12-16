/**
 * Re-contact gate (F-S5-05, GC-C5, D594): never to a suppressed person; inside an open not-now
 * window only on a new dated signal published after their reply, and at most once per window;
 * otherwise only on a new dated signal. The 90-day re-engagement rule is a separate check
 * (followups/re-engage) and both must pass there.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { accountSuppressed, datedSignals, type Q } from "./common";
import { windowStartMs } from "./not-now";

export type RecontactCode = "not_now_window" | "no_signal" | "too_soon" | "suppressed";
export type RecontactResult = { ok: true; signalSourceId: string } | { ok: false; code: RecontactCode; reason: string };

export const RECONTACT_REASONS: Record<RecontactCode, string> = {
  not_now_window: "They asked for later. Re-contact is blocked until the follow-up date, unless there is a new dated signal (once per window).",
  no_signal: "Re-contact only on a new dated signal (news, hiring, funding or a launch with its own date).",
  too_soon: "Too soon: re-engagement needs a new dated signal at least 90 days after the end.",
  suppressed: "They opted out (on your do-not-contact list), so they are never re-contacted.",
};

const USED = "recontact:";

interface Window {
  taskId: string;
  startMs: number;
  dueMs: number;
  used: boolean;
}

/** The newest not-now window on the account, if any. */
async function notNowWindow(q: Q, accountId: string): Promise<Window | null> {
  const r = await q.query<{ id: string; source_ref: string; due_ms: number; note: string | null; created_ms: number }>(
    `select id, source_ref, (extract(epoch from due_at) * 1000)::float8 as due_ms, note, (extract(epoch from created_at) * 1000)::float8 as created_ms
       from tasks where kind = 'not_now' and account_id = $1 and status in ('open','done') order by due_at desc limit 1`,
    [accountId],
  );
  const t = r.rows[0];
  if (!t) return null;
  return { taskId: t.id, startMs: await windowStartMs(q as Db, t.source_ref, Number(t.created_ms)), dueMs: Number(t.due_ms), used: (t.note ?? "").startsWith(USED) };
}

const no = (code: RecontactCode): RecontactResult => ({ ok: false, code, reason: RECONTACT_REASONS[code] });

export async function checkRecontact(db: Pick<Db, "query">, a: { accountId: string; nowMs: number }): Promise<RecontactResult> {
  if (await accountSuppressed(db, a.accountId)) return no("suppressed");
  const w = await notNowWindow(db, a.accountId);
  if (w && a.nowMs < w.dueMs) {
    if (w.used) return no("not_now_window");
    const sig = await datedSignals(db, a.accountId, w.startMs, a.nowMs);
    return sig[0] ? { ok: true, signalSourceId: sig[0].sourceId } : no("not_now_window");
  }
  const sig = await datedSignals(db, a.accountId, w ? w.startMs : 0, a.nowMs);
  return sig.length ? { ok: true, signalSourceId: sig[sig.length - 1].sourceId } : no("no_signal");
}

/** The Owner re-contacts on this signal: uses the not-now window's one touch. */
export async function recordRecontact(
  db: Db,
  ctx: ActionContext,
  a: { accountId: string; signalSourceId: string; idempotencyId: string; nowMs: number },
): Promise<ActionResult<{ signalSourceId: string }>> {
  const check = await checkRecontact(db, a);
  if (!check.ok) return { ok: false, code: "invalid", message: check.reason };
  if (check.signalSourceId !== a.signalSourceId) {
    const ok = (await datedSignals(db, a.accountId, 0, a.nowMs)).some((s) => s.sourceId === a.signalSourceId);
    if (!ok) return { ok: false, code: "invalid", message: RECONTACT_REASONS.no_signal };
  }
  const w = await notNowWindow(db, a.accountId);
  return runAction(db, ctx, {
    name: "task.recontact",
    idempotencyId: a.idempotencyId,
    subject: a.accountId,
    input: a,
    run: async (tx) => {
      if (w && a.nowMs < w.dueMs) await tx.query("update tasks set note = $2 where id = $1", [w.taskId, `${USED}${a.signalSourceId}`]);
      return { signalSourceId: a.signalSourceId };
    },
  });
}
