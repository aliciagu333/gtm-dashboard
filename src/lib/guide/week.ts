/**
 * Guided first week (BP-24, F-S1-09, D576): seven small tasks, one a day. Doing a task saves
 * progress; the next task appears the next calendar day (UTC). "Hide guide" hides all of it and
 * keeps the progress. Stored as a local preference (settings_local "guide"), changed only
 * through the action wrapper.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export interface GuideTask {
  id: string;
  title: string;
  /** Where the task is done. */
  href: string;
}

export const GUIDE_TASKS: readonly GuideTask[] = [
  { id: "setup", title: "Finish setup: what you sell and where you are", href: "/setup" },
  { id: "key", title: "Add your own Claude key so the agent can research", href: "/settings?section=keys" },
  { id: "gmail", title: "Connect Gmail so replies are caught", href: "/settings" },
  { id: "accounts", title: "Look through your accounts and who fits", href: "/accounts" },
  { id: "review", title: "Review the first drafts the agent wrote", href: "/" },
  { id: "data", title: "Check where your data lives and that it is backed up", href: "/data" },
  { id: "menu", title: "Press Ctrl+K (⌘K on a Mac) to find any action", href: "/" },
];

const PREF = "guide";
const DAY_MS = 86_400_000;

interface GuideStore {
  done: { id: string; atMs: number }[];
  hidden: boolean;
}

export interface GuideState {
  /** Today's task, or null when today's task is done, the week is over or the guide is hidden. */
  today: GuideTask | null;
  done: string[];
  hidden: boolean;
  /** 1-based number of today's task (7 when all are done). */
  day: number;
}

async function readStore(db: Pick<Db, "query">): Promise<GuideStore> {
  const r = await db.query<{ value: Partial<GuideStore> }>("select value from settings_local where name = $1", [PREF]);
  const v = r.rows[0]?.value ?? {};
  return { done: Array.isArray(v.done) ? v.done : [], hidden: v.hidden === true };
}

export async function guideState(db: Db, _ws: string, opts: { nowMs: number }): Promise<GuideState> {
  const s = await readStore(db);
  const done = s.done.map((d) => d.id);
  const next = GUIDE_TASKS.find((t) => !done.includes(t.id)) ?? null;
  const last = s.done[s.done.length - 1];
  const dayOf = (ms: number) => Math.floor(ms / DAY_MS);
  const waitingForTomorrow = !!last && dayOf(last.atMs) >= dayOf(opts.nowMs);
  return {
    today: s.hidden || waitingForTomorrow ? null : next,
    done,
    hidden: s.hidden,
    day: Math.min(GUIDE_TASKS.length, done.length + (waitingForTomorrow ? 0 : 1)),
  };
}

async function write(tx: Pick<Db, "query">, s: GuideStore): Promise<void> {
  await tx.query(
    "insert into settings_local (name, value) values ($1, $2::jsonb) on conflict (name) do update set value = excluded.value, updated_at = now()",
    [PREF, JSON.stringify(s)],
  );
}

export function completeGuideTask(
  db: Db,
  ctx: ActionContext,
  opts: { taskId: string; idempotencyId: string; nowMs: number },
): Promise<ActionResult<null>> {
  return runAction<null>(db, ctx, {
    name: "guide.complete",
    idempotencyId: opts.idempotencyId,
    input: opts.taskId,
    validate: (v) => GUIDE_TASKS.some((t) => t.id === v) || "That guide task doesn't exist.",
    subject: opts.taskId,
    run: async (tx) => {
      const s = await readStore(tx);
      if (!s.done.some((d) => d.id === opts.taskId)) s.done.push({ id: opts.taskId, atMs: opts.nowMs });
      await write(tx, s);
      return null;
    },
  });
}

export function hideGuide(db: Db, ctx: ActionContext, opts: { idempotencyId: string }): Promise<ActionResult<null>> {
  return runAction<null>(db, ctx, {
    name: "guide.hide",
    idempotencyId: opts.idempotencyId,
    run: async (tx) => {
      const s = await readStore(tx);
      await write(tx, { ...s, hidden: true });
      return null;
    },
  });
}
