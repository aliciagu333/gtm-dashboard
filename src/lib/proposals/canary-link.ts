/**
 * BP-28 proposals on BP-19's canary (LG-4, LG-5, D613, CC-09). The canary itself (start, share,
 * the LG-5 rollback rule, rollback) is BP-19's `@/lib/learning/canary`; this file only ties a
 * proposal and its config versions to it. A proposal's canary runs in the BP-19 bucket
 * `config:<config key>`, so at most one change per config key is ever being tried.
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import { auditAppend } from "@/lib/db/audit";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { CANARY_MAX_SHARE, createLearningCanary, shouldRollback } from "@/lib/learning/canary";

type Reader = Pick<PgClient, "query">;

export const canaryBucket = (configKey: string) => `config:${configKey}`;

export interface ConfigCanary {
  proposalId: string;
  title: string;
  active: boolean;
  share: number;
  fromVersion: number;
  toVersion: number;
  stage: string | null;
  state: "running" | "kept" | "rolled_back";
}

interface CanaryRow {
  id: string;
  title: string;
  status: string;
  from_version: number;
  to_version: number;
  stage: string | null;
}

/** The running canary for a config key, from the proposal and BP-19's canary row. */
export async function configCanaryStatus(db: Reader, ws: string, configKey: string): Promise<ConfigCanary | null> {
  const r = await db.query<CanaryRow>(
    "select id::text as id, title, status, from_version, to_version, stage from proposals where workspace_id = $1 and config_key = $2 and status = 'canary'",
    [ws, configKey],
  );
  const p = r.rows[0];
  if (!p) return null;
  const c = await db.query<{ share: string; status: string }>(
    "select share::text as share, status from learning_canaries where workspace_id = $1 and change_id = $2 order by started_at desc limit 1",
    [ws, p.id],
  );
  const running = c.rows[0]?.status === "running";
  return {
    proposalId: p.id,
    title: p.title,
    active: running,
    share: running ? Math.min(Number(c.rows[0].share), CANARY_MAX_SHARE) : 0,
    fromVersion: Number(p.from_version),
    toVersion: Number(p.to_version),
    stage: p.stage,
    state: running ? "running" : "rolled_back",
  };
}

/** Starts BP-19's canary for an approved proposal at most at 20% (LG-4). */
export async function startProposalCanary(db: Db, ws: string, input: { proposalId: string; configKey: string; approvedBy: string }): Promise<void> {
  await createLearningCanary(db).start(ws, { changeId: input.proposalId, bucket: canaryBucket(input.configKey), approvedBy: input.approvedBy }, CANARY_MAX_SHARE);
}

export async function abandonProposalCanary(db: Db, ws: string, proposalId: string, reason: string): Promise<void> {
  await createLearningCanary(db).rollback(ws, proposalId, reason);
}

/** The config versions that are not in force: a running canary's or a rolled-back proposal's new version. */
async function versionsNotInForce(db: Reader, ws: string, stage: string): Promise<number[]> {
  const r = await db.query<{ v: number }>(
    "select to_version as v from proposals where workspace_id = $1 and (stage = $2 or stage is null) and to_version is not null and status in ('canary','rolled_back')",
    [ws, stage],
  );
  return r.rows.map((x) => Number(x.v));
}

/**
 * The config version a new sequence (and its drafts) is generated under: the newest version in
 * force, or a running canary's new version with probability equal to its share (≤ 20%).
 */
export async function configVersionForNewSequence(db: Reader, ws: string, input: { stage: string; rand: () => number }): Promise<number> {
  const hidden = await versionsNotInForce(db, ws, input.stage);
  const base = await db.query<{ v: number | null }>(
    "select max(version)::int as v from agent_configs where workspace_id = $1 and stage = $2 and not (version = any($3::int[]))",
    [ws, input.stage, hidden],
  );
  const inForce = base.rows[0]?.v ?? 1;
  const canaries = await db.query<{ id: string; config_key: string; to_version: number }>(
    "select id::text as id, config_key, to_version from proposals where workspace_id = $1 and (stage = $2 or stage is null) and status = 'canary' order by decided_at, id",
    [ws, input.stage],
  );
  for (const c of canaries.rows) {
    const s = await configCanaryStatus(db, ws, c.config_key);
    if (s && s.active && input.rand() < s.share) return Number(c.to_version);
  }
  return Number(inForce);
}

export type RollbackTrigger = "bounces" | "complaints" | "reject_rate" | "p_worse";

export interface CanarySignals {
  bounceRate?: number;
  complaintRate?: number;
  /** Owner reject-rate change in percentage points. */
  rejectRateDeltaPts?: number;
  pWorse?: number;
}

function triggerOf(reason: string): RollbackTrigger {
  if (/bounce/.test(reason)) return "bounces";
  if (/complaint/.test(reason)) return "complaints";
  if (/reject/.test(reason)) return "reject_rate";
  return "p_worse";
}

/** Writes the proposal side of a rollback BP-19 has done: status, changelog row back to the old version, audit. */
async function recordRollback(tx: PgClient, ws: string, p: { id: string; config_key: string; from_version: number; stage: string | null; title: string }, reason: string, atMs: number) {
  const moved = await tx.query("update proposals set status = 'rolled_back' where id = $1 and status = 'canary' returning id", [p.id]);
  if (!moved.rows.length) return;
  await tx.query(
    `insert into config_changelog (workspace_id, stage, version, config_key, kind, proposal_id, reason, at)
     values ($1, $2, $3, $4, 'rollback', $5, $6, to_timestamp($7 / 1000.0))`,
    [ws, p.stage, p.from_version, p.config_key, p.id, `Rolled back "${p.title}" automatically: ${reason}`.slice(0, 300), atMs],
  );
  await auditAppend(tx, { ws, actorKind: "system", actorId: "learning", action: "proposal.rollback", subject: p.id, detail: { reason, configKey: p.config_key } });
}

/**
 * LG-5 during a proposal's canary: BP-19's rule decides, BP-19's rollback ends the canary, and the
 * changelog shows it. Also catches up a rollback BP-19's weekly check already did. Never expands
 * a canary: no answer for 7 days leaves it at its share (LEARNING §4).
 */
export async function proposalRollbackCheck(
  db: Db,
  ws: string,
  input: { configKey: string; nowMs: number; signals?: CanarySignals },
): Promise<{ rolledBack: boolean; trigger: RollbackTrigger | null }> {
  const p = (
    await db.query<{ id: string; config_key: string; from_version: number; stage: string | null; title: string }>(
      "select id::text as id, config_key, from_version, stage, title from proposals where workspace_id = $1 and config_key = $2 and status = 'canary'",
      [ws, input.configKey],
    )
  ).rows[0];
  if (!p) return { rolledBack: false, trigger: null };
  const c = await db.query<{ status: string; reason: string | null }>(
    "select status, reason from learning_canaries where workspace_id = $1 and change_id = $2 order by started_at desc limit 1",
    [ws, p.id],
  );
  let reason: string | null = c.rows[0] && c.rows[0].status === "rolled_back" ? (c.rows[0].reason ?? "a safety signal") : null;
  if (!reason && input.signals) {
    const s = input.signals;
    reason = shouldRollback({
      sends: 0,
      bounceRate: s.bounceRate ?? null,
      complaintRate: s.complaintRate ?? null,
      ownerRejectRateDelta: s.rejectRateDeltaPts === undefined ? null : s.rejectRateDeltaPts / 100,
      probWorse: s.pWorse ?? null,
    });
    if (reason) await createLearningCanary(db).rollback(ws, p.id, reason);
  }
  if (!reason) return { rolledBack: false, trigger: null };
  const why = reason;
  await db.writeOnce(`proposal.rollback:${ws}:${p.id}`, (tx) => recordRollback(tx, ws, p, why, input.nowMs));
  return { rolledBack: true, trigger: triggerOf(why) };
}

/** Catches up every proposal whose canary BP-19 rolled back (at app open and on the Lessons tab). */
export async function syncProposalCanaries(db: Db, ws: string, nowMs: number): Promise<void> {
  const r = await db.query<{ config_key: string }>("select config_key from proposals where workspace_id = $1 and status = 'canary'", [ws]);
  for (const row of r.rows) await proposalRollbackCheck(db, ws, { configKey: row.config_key, nowMs });
}

const invalid = (message: string): ActionResult<never> => ({ ok: false, code: "invalid", message });

/** Keep: the Owner applies the canary's version to every new draft (PROPOSAL Keep, LEARNING §4). */
export async function keepProposalChange(db: Db, ctx: ActionContext, input: { configKey: string; nowMs: number; idempotencyId?: string }): Promise<ActionResult<{ status: string }>> {
  const p = (
    await db.query<{ id: string; stage: string | null; to_version: number; title: string; proposed_by: string }>(
      "select id::text as id, stage, to_version, title, proposed_by from proposals where workspace_id = $1 and config_key = $2 and status = 'canary'",
      [ctx.ws, input.configKey],
    )
  ).rows[0];
  if (ctx.role === "owner" && !p) return invalid("Nothing is being tried for this right now.");
  if (p && ctx.actorId && ctx.actorId === p.proposed_by) return invalid("A change can't be approved by the one who proposed it.");
  return runAction(db, ctx, {
    name: "proposal.keep",
    idempotencyId: input.idempotencyId ?? `proposal.keep:${p?.id ?? "none"}`,
    subject: p?.id,
    run: async (tx) => {
      if (!p) return { status: "" };
      await tx.query("update proposals set status = 'kept' where id = $1", [p.id]);
      // BP-19's canary row ends as kept (its own keep for lessons does the same).
      await tx.query("update learning_canaries set status = 'kept', ended_at = now() where workspace_id = $1 and change_id = $2 and status = 'running'", [ctx.ws, p.id]);
      await tx.query(
        `insert into config_changelog (workspace_id, stage, version, config_key, kind, proposal_id, reason, at)
         values ($1, $2, $3, $4, 'keep', $5, $6, to_timestamp($7 / 1000.0))`,
        [ctx.ws, p.stage, p.to_version, input.configKey, p.id, `Kept "${p.title}" for every new draft`.slice(0, 300), input.nowMs],
      );
      return { status: "kept" };
    },
  });
}

/** Undo: the Owner ends the canary and new drafts go back to the old version. */
export async function undoProposalChange(db: Db, ctx: ActionContext, input: { configKey: string; nowMs: number; idempotencyId?: string }): Promise<ActionResult<{ status: string }>> {
  const p = (
    await db.query<{ id: string; stage: string | null; from_version: number; title: string }>(
      "select id::text as id, stage, from_version, title from proposals where workspace_id = $1 and config_key = $2 and status = 'canary'",
      [ctx.ws, input.configKey],
    )
  ).rows[0];
  if (ctx.role === "owner" && !p) return invalid("Nothing is being tried for this right now.");
  return runAction(db, ctx, {
    name: "proposal.undo",
    idempotencyId: input.idempotencyId ?? `proposal.undo:${p?.id ?? "none"}`,
    subject: p?.id,
    run: async (tx) => {
      if (!p) return { status: "" };
      await tx.query("update proposals set status = 'rolled_back' where id = $1", [p.id]);
      await tx.query("update learning_canaries set status = 'undone', ended_at = now() where workspace_id = $1 and change_id = $2 and status = 'running'", [ctx.ws, p.id]);
      await tx.query(
        `insert into config_changelog (workspace_id, stage, version, config_key, kind, proposal_id, reason, at)
         values ($1, $2, $3, $4, 'undo', $5, $6, to_timestamp($7 / 1000.0))`,
        [ctx.ws, p.stage, p.from_version, input.configKey, p.id, `Undid "${p.title}"; new drafts use the earlier version`.slice(0, 300), input.nowMs],
      );
      return { status: "rolled_back" };
    },
  });
}
