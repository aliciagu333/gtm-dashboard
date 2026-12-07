/**
 * Research batches (AGENTS §5 steps 1–4, F-S2-18). requestBatch queues one research job for the
 * chosen accounts, and is refused with "Finish step 0 first" while the current stage's step 0
 * is open (the jobs trigger refuses it too, so no other path can skip the gate). runBatch runs
 * agent 3 on each account in turn: a budget or cost stop, or a stage switch, stops the batch at
 * the next account and keeps what was found; each researched account gets a verify job (agent 4).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { jobKey, CURRENT_JOB_SCHEMA_VERSION } from "../jobs/queue";
import { readCurrentStage } from "../stage/config";
import { isStep0Done } from "./step0";
import { runResearcher, RESEARCH_STOP, type ResearcherDeps } from "./researcher";

export const STEP0_FIRST = "Finish step 0 first";
export const MAX_BATCH = 500;

const BATCH_MESSAGES = {
  accounts: "Choose up to 500 accounts from your list.",
} as const;

async function insertJob(tx: PgClient, ws: string, kind: "research" | "verify", payload: Record<string, unknown>): Promise<void> {
  await tx.query(
    `insert into jobs (workspace_id, kind, payload, schema_version, idempotency_key, run_after, status, attempts, max_attempts)
     values ($1, $2, $3::jsonb, $4, $5, now(), 'queued', 0, 3)
     on conflict (workspace_id, idempotency_key) do nothing`,
    [ws, kind, JSON.stringify(payload), CURRENT_JOB_SCHEMA_VERSION, jobKey(kind, ws, payload)],
  );
}

/** Queue a research batch (Owner). Refused with "Finish step 0 first" before step 0. */
export async function requestBatch(
  db: Db,
  ctx: ActionContext,
  input: { accountIds: string[]; idempotencyId: string },
): Promise<ActionResult<{ queued: number }>> {
  if (!(await isStep0Done(db, ctx.ws))) {
    return ctx.role === "owner"
      ? { ok: false, code: "invalid", message: STEP0_FIRST }
      : { ok: false, code: "forbidden", message: "You don't have permission to do that." };
  }
  const ids = Array.isArray(input.accountIds) ? [...new Set(input.accountIds.filter((x) => typeof x === "string" && x))] : [];
  return runAction(db, ctx, {
    name: "research.batch.request",
    idempotencyId: input.idempotencyId,
    input: ids,
    subject: ctx.ws,
    validate: () => (ids.length > 0 && ids.length <= MAX_BATCH ? true : BATCH_MESSAGES.accounts),
    run: async (tx) => {
      // Only this workspace's accounts are researched (an id from elsewhere is dropped).
      const own = await tx.query<{ id: string }>("select id from accounts where workspace_id = $1 and id::text = any($2::text[])", [ctx.ws, ids]);
      const accountIds = own.rows.map((r) => r.id).sort();
      if (accountIds.length > 0) await insertJob(tx, ctx.ws, "research", { accountIds, requestId: input.idempotencyId });
      return { queued: accountIds.length };
    },
  });
}

export interface BatchOutcome {
  done: string[];
  stopped: { accountId: string; reason: string } | null;
}

/** Runs agent 3 on each account (the research job's handler). */
export async function runBatch(db: Db, deps: ResearcherDeps, input: { ws: string; accountIds: string[]; nowMs: number }): Promise<BatchOutcome> {
  const stage = await readCurrentStage(db, input.ws);
  const done: string[] = [];
  for (const accountId of input.accountIds) {
    if ((await readCurrentStage(db, input.ws)) !== stage) return { done, stopped: { accountId, reason: RESEARCH_STOP.stage } };
    const out = await runResearcher(db, deps, { ws: input.ws, accountId, nowMs: input.nowMs });
    if (out.status === "stopped") return { done, stopped: { accountId, reason: out.stopReason ?? RESEARCH_STOP.budget } };
    if (out.status === "done") {
      done.push(accountId);
      await db.writeInfra(`verify.enqueue:${accountId}:${input.nowMs}`, (tx) => insertJob(tx, input.ws, "verify", { accountId, after: "research", at: input.nowMs }));
    }
    // "refused" (suppressed, or no longer in the list): skipped, the batch goes on.
  }
  return { done, stopped: null };
}
