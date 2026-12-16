/**
 * Not-now (F-S5-05, D594): a "not right now" reply becomes one dated task, 30 days out by default;
 * the Owner may move it anywhere inside 30–45 days from the reply. Re-contact inside the window
 * needs a new dated signal and happens at most once (followups/recontact).
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { FOLLOWUP_DAY_MS, insertTaskOnce, jobWrite, replyInfo, taskById, ts } from "./common";

export const NOT_NOW_DAYS = { min: 30, max: 45, default: 30 } as const;

export const NOT_NOW_MESSAGES = {
  task: "We couldn't find that follow-up.",
  window: `Pick a date ${NOT_NOW_DAYS.min}–${NOT_NOW_DAYS.max} days after their reply.`,
  reply: "We couldn't find that reply.",
} as const;

/** When the not-now window starts: the reply's own time (the task's source). */
export async function windowStartMs(db: Pick<Db, "query">, replyId: string, fallbackMs: number): Promise<number> {
  const r = await db.query<{ ms: number }>("select (extract(epoch from received_at) * 1000)::float8 as ms from replies where id::text = $1", [replyId]);
  return r.rows[0] ? Number(r.rows[0].ms) : fallbackMs;
}

/** A not-now reply: one open task due 30 days after the reply. A re-run makes no second task. */
export async function onNotNowReply(db: Db, a: { replyId: string; nowMs: number }): Promise<{ taskId: string | null; created: boolean }> {
  const r = await replyInfo(db, a.replyId);
  if (!r) return { taskId: null, created: false };
  const start = Math.min(r.receivedMs || a.nowMs, a.nowMs);
  const out = await jobWrite(db, `task.not_now:${r.id}`, r.ws, "task.not_now.create", r.id, (tx) =>
    insertTaskOnce(tx, { ws: r.ws, kind: "not_now", accountId: r.accountId, personId: r.personId, dueMs: start + NOT_NOW_DAYS.default * FOLLOWUP_DAY_MS, sourceRef: r.id }),
  );
  if (out) return { taskId: out.id, created: out.created };
  const t = await db.query<{ id: string }>("select id from tasks where kind = 'not_now' and source_ref = $1", [r.id]);
  return { taskId: t.rows[0]?.id ?? null, created: false };
}

class NotNowRefusal extends Error {}

/**
 * NOTNOW.task: the Owner moves the follow-up date, inside 30–45 days of the reply only. The task is
 * read and checked inside the action's own transaction, so a read right after the click sees it.
 */
export async function setNotNowDate(
  db: Db,
  ctx: ActionContext,
  a: { taskId: string; dueAtMs: number; idempotencyId: string; nowMs: number },
): Promise<ActionResult<{ dueAtMs: number }>> {
  return runAction(db, ctx, {
    name: "task.not_now.date",
    idempotencyId: a.idempotencyId,
    subject: a.taskId,
    input: a,
    validate: () => (Number.isFinite(Number(a.dueAtMs)) ? true : NOT_NOW_MESSAGES.window),
    run: async (tx) => {
      const t = await taskById(tx, ctx.ws, a.taskId);
      if (!t || t.kind !== "not_now") throw new NotNowRefusal(NOT_NOW_MESSAGES.task);
      const start = await windowStartMs(tx, t.source_ref, t.created_ms);
      const days = (Number(a.dueAtMs) - start) / FOLLOWUP_DAY_MS;
      if (!(days >= NOT_NOW_DAYS.min && days <= NOT_NOW_DAYS.max)) throw new NotNowRefusal(NOT_NOW_MESSAGES.window);
      await tx.query(`update tasks set due_at = ${ts("$2")} where id = $1`, [t.id, a.dueAtMs]);
      return { dueAtMs: a.dueAtMs };
    },
  }).catch((e: unknown) => {
    if (e instanceof NotNowRefusal) return { ok: false as const, code: "invalid" as const, message: e.message };
    throw e;
  });
}
