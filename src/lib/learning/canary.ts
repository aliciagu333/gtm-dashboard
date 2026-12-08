/**
 * The canary and automatic rollback (LEARNING LG-4, LG-5; contract CT-W/learning-canary).
 * A proposed change does nothing until the Owner presses Keep; then it runs for at most 20% of
 * sends in its bucket (one running change per bucket, one new change per bucket per cycle).
 * Keep again applies it fully; Undo reverts it. The weekly check rolls a change back by itself
 * on bounces > 1%, complaints ≥ 0.1%, Owner reject rate +15 points, or P(worse) ≥ 0.9, and then
 * tells the Owner (the rollback is written first; a notification failure never undoes it).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { auditAppend } from "../db/audit";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { provider } from "../contracts/providers";
import { CANARY_MAX_SHARE, type CanaryChange, type CanaryHealth, type LearningCanary } from "../contracts/learning-canary";

export { CANARY_MAX_SHARE };

type Reader = Pick<PgClient, "query">;

/** LG-5. Unknown (null) is not a breach here; the card shows "no data yet", never 0%. */
export function shouldRollback(h: CanaryHealth): string | null {
  if (h.bounceRate !== null && h.bounceRate > 0.01) return "bounces above 1%";
  if (h.complaintRate !== null && h.complaintRate >= 0.001) return "complaints at 0.1% or more";
  if (h.ownerRejectRateDelta !== null && h.ownerRejectRateDelta >= 0.15) return "your reject rate rose 15 points";
  if (h.probWorse !== null && h.probWorse >= 0.9) return "it is very likely doing worse";
  return null;
}

const clampShare = (s: number) => Math.min(Math.max(Number.isFinite(s) ? s : 0, 0.01), CANARY_MAX_SHARE);

async function startIn(tx: Reader, ws: string, change: CanaryChange, share: number): Promise<void> {
  if (!change.approvedBy) throw new Error("a change needs the Owner's approval (LG-4)");
  const busy = await tx.query("select 1 from learning_canaries where workspace_id = $1 and bucket = $2 and status = 'running'", [ws, change.bucket]);
  if (busy.rows.length > 0) throw new Error("one change per bucket per cycle (LG-4)");
  await tx.query(
    "insert into learning_canaries (workspace_id, change_id, bucket, share, approved_by) values ($1, $2, $3, $4, $5)",
    [ws, change.changeId, change.bucket, clampShare(share), change.approvedBy],
  );
}

/** The real CT-W learning-canary over `learning_canaries`. */
export function createLearningCanary(db: Db): LearningCanary {
  return {
    async start(ws, change, share) {
      await db.writeOnce(`canary.start:${ws}:${change.changeId}:${globalThis.crypto.randomUUID()}`, (tx) => startIn(tx, ws, change, share));
    },
    async share(ws, bucket) {
      const r = await db.query<{ share: string }>(
        "select share::text as share from learning_canaries where workspace_id = $1 and bucket = $2 and status = 'running'",
        [ws, bucket],
      );
      return r.rows.length ? Math.min(Number(r.rows[0].share), CANARY_MAX_SHARE) : 0;
    },
    shouldRollback: (h) => shouldRollback(h) !== null,
    async rollback(ws, changeId, reason) {
      await db.writeOnce(`canary.rollback:${ws}:${changeId}:${globalThis.crypto.randomUUID()}`, async (tx) => {
        await tx.query(
          "update learning_canaries set status = 'rolled_back', reason = $3, ended_at = now() where workspace_id = $1 and change_id = $2 and status = 'running'",
          [ws, changeId, reason],
        );
      });
    },
  };
}

export interface CanaryStatus {
  lessonId: string;
  changeId: string;
  share: number;
  state: "running";
}

export async function canaryStatus(db: Reader, ws: string, bucket: string): Promise<CanaryStatus | null> {
  const r = await db.query<{ change_id: string; share: string }>(
    "select change_id, share::text as share from learning_canaries where workspace_id = $1 and bucket = $2 and status = 'running'",
    [ws, bucket],
  );
  if (!r.rows.length) return null;
  return { lessonId: r.rows[0].change_id, changeId: r.rows[0].change_id, share: Number(r.rows[0].share), state: "running" };
}

interface LessonRow {
  id: string;
  workspace_id: string;
  kind: string;
  bucket: string | null;
  status: string;
  proposed_by: string;
}

async function lessonRow(db: Reader, ws: string, id: string): Promise<LessonRow | null> {
  const r = await db.query<LessonRow>(
    "select id, workspace_id, kind, bucket, status, proposed_by from lessons where workspace_id = $1 and id::text = $2",
    [ws, id],
  );
  return r.rows[0] ?? null;
}

const invalid = (message: string): ActionResult<never> => ({ ok: false, code: "invalid", message });

/** LESSON.keep: proposed → canary (≤ 20%); canary → kept (applied beyond the canary). Owner only. */
export async function keepLesson(db: Db, ctx: ActionContext, input: { lessonId: string; idempotencyId: string }): Promise<ActionResult<{ status: string }>> {
  if (ctx.role !== "owner") return runAction(db, ctx, { name: "lesson.keep", idempotencyId: input.idempotencyId, run: async () => ({ status: "" }) });
  const l = await lessonRow(db.raw, ctx.ws, input.lessonId);
  if (!l) return invalid("That suggestion isn't there any more.");
  if (ctx.actorId && l.proposed_by === ctx.actorId) return invalid("A change can't be approved by the one who proposed it.");
  if (!["proposed", "canary"].includes(l.status)) return invalid("This suggestion was already decided.");
  if (l.status === "proposed" && l.kind === "change" && l.bucket) {
    const recent = await db.query(
      `select 1 from learning_canaries where workspace_id = $1 and bucket = $2
         and (status = 'running' or started_at >= now() - interval '7 days')`,
      [ctx.ws, l.bucket],
    );
    if (recent.rows.length > 0) return invalid("One change at a time here: another change in this area is already being tried this week.");
  }
  return runAction(db, ctx, {
    name: "lesson.keep",
    idempotencyId: input.idempotencyId,
    subject: l.id,
    run: async (tx) => {
      let next: string;
      if (l.status === "canary") {
        next = "kept";
        await tx.query("update learning_canaries set status = 'kept', ended_at = now() where workspace_id = $1 and change_id = $2 and status = 'running'", [ctx.ws, l.id]);
      } else if (l.kind === "change" && l.bucket) {
        next = "canary";
        await startIn(tx, ctx.ws, { changeId: l.id, bucket: l.bucket, approvedBy: ctx.actorId ?? "owner" }, CANARY_MAX_SHARE);
      } else {
        next = "kept";
      }
      await tx.query("update lessons set status = $2 where id = $1", [l.id, next]);
      await tx.query(
        "insert into lesson_decisions (workspace_id, lesson_id, decision, actor_kind, actor_id) values ($1, $2, 'keep', 'user', $3)",
        [ctx.ws, l.id, ctx.actorId ?? null],
      );
      return { status: next };
    },
  });
}

/** LESSON.undo: reverts a change (proposed, canary or kept) to the last known-good. Owner only. */
export async function undoLesson(db: Db, ctx: ActionContext, input: { lessonId: string; idempotencyId: string }): Promise<ActionResult<{ status: string }>> {
  if (ctx.role !== "owner") return runAction(db, ctx, { name: "lesson.undo", idempotencyId: input.idempotencyId, run: async () => ({ status: "" }) });
  const l = await lessonRow(db.raw, ctx.ws, input.lessonId);
  if (!l) return invalid("That suggestion isn't there any more.");
  if (!["proposed", "canary", "kept"].includes(l.status)) return invalid("This suggestion was already decided.");
  return runAction(db, ctx, {
    name: "lesson.undo",
    idempotencyId: input.idempotencyId,
    subject: l.id,
    run: async (tx) => {
      await tx.query(
        "update learning_canaries set status = 'undone', ended_at = now() where workspace_id = $1 and change_id = $2 and status in ('running','kept')",
        [ctx.ws, l.id],
      );
      await tx.query("update lessons set status = 'undone' where id = $1", [l.id]);
      await tx.query(
        "insert into lesson_decisions (workspace_id, lesson_id, decision, actor_kind, actor_id) values ($1, $2, 'undo', 'user', $3)",
        [ctx.ws, l.id, ctx.actorId ?? null],
      );
      return { status: "undone" };
    },
  });
}

export interface CanaryCheck {
  changeId: string;
  rolledBack: boolean;
  trigger: string | null;
}

/** LG-5 weekly check: rolls back breaching canaries, records it, then tells the Owner. Never expands. */
export async function checkCanaries(
  db: Db,
  ws: string,
  opts: { healthOf: (c: { changeId: string; bucket: string; share: number }) => Promise<CanaryHealth> },
): Promise<CanaryCheck[]> {
  const running = await db.query<{ change_id: string; bucket: string; share: string }>(
    "select change_id, bucket, share::text as share from learning_canaries where workspace_id = $1 and status = 'running' order by started_at",
    [ws],
  );
  const out: CanaryCheck[] = [];
  for (const c of running.rows) {
    const trigger = shouldRollback(await opts.healthOf({ changeId: c.change_id, bucket: c.bucket, share: Number(c.share) }));
    if (!trigger) {
      out.push({ changeId: c.change_id, rolledBack: false, trigger: null });
      continue;
    }
    await db.writeOnce(`canary.autorollback:${ws}:${c.change_id}`, async (tx) => {
      await tx.query(
        "update learning_canaries set status = 'rolled_back', reason = $3, ended_at = now() where workspace_id = $1 and change_id = $2 and status = 'running'",
        [ws, c.change_id, trigger],
      );
      const isLesson = await tx.query<{ id: string }>("select id from lessons where workspace_id::text = $1 and id::text = $2", [ws, c.change_id]);
      if (isLesson.rows.length) {
        await tx.query("update lessons set status = 'rolled_back' where id = $1", [isLesson.rows[0].id]);
        await tx.query(
          "insert into lesson_decisions (workspace_id, lesson_id, decision, actor_kind, reason) values ($1, $2, 'rollback', 'system', $3)",
          [ws, isLesson.rows[0].id, trigger],
        );
      }
      await auditAppend(tx, { ws, actorKind: "system", actorId: "learning", action: "lesson.rollback", subject: c.change_id, detail: { trigger, bucket: c.bucket } });
    });
    out.push({ changeId: c.change_id, rolledBack: true, trigger });
    try {
      await provider("notify-founder").notify(ws, {
        kind: "other",
        title: `We undid last week's change automatically: ${trigger}.`,
        link: "/",
        safety: false,
      });
    } catch {
      // The rollback is already written; telling the founder can wait for the next open.
    }
  }
  return out;
}
