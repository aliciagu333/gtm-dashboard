/**
 * Improvement proposals (BP-28, F-S7-06, LEARNING §4 and §7, D610-D616). One proposal per
 * area ("bucket") per weekly cycle; the Owner approves; BP-20's regression runner must pass first
 * (its live part estimated and shown first, under the cost cap); then BP-19's canary at most 20%
 * with automatic rollback (./canary-link, `@/lib/learning/canary`); then Keep or Undo. The
 * proposer is never the applier (LG-4) and LG-1 fields can't be proposed at all. Features and
 * front/back-end proposals are ideas the founder copies: never applied, no canary, nothing sent.
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import { auditAppend } from "@/lib/db/audit";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { callModel, type CallModelDeps } from "@/lib/ai/client";
import { reserve, settle, release, formatUsd } from "@/lib/cost/reservation";
import { worstCaseCallUsd } from "@/lib/cost/estimate";
import { modelForTier } from "@/lib/ai/registry";
import { localWeekday, previousWeekKey, weekKey } from "@/lib/learning/period";
import {
  abandonProposalCanary,
  configCanaryStatus,
  startProposalCanary,
} from "./canary-link";
import { PROPOSAL_BUCKETS, applyDiff, isIdeaBucket, refusalReason, type DiffLine, type ProposalBucket } from "./rules";

type Reader = Pick<PgClient, "query">;

export const PROPOSAL_EXPIRY_DAYS = 7;
const DAY_MS = 86_400_000;

export interface EvidenceRef {
  kind: string;
  text: string;
  n?: number;
}

export interface RegressionRunner {
  estimate(input: { configKey: string; diff: DiffLine[] }): Promise<{ liveCostUsd: number; overCostCap: boolean }>;
  run(input: { configKey: string; diff: DiffLine[] }): Promise<{ runId: string; passed: boolean; failures: string[] }>;
}

export interface ProposalRow {
  id: string;
  bucket: ProposalBucket;
  cycle: string;
  title: string;
  diff: DiffLine[];
  evidence_refs: EvidenceRef[];
  status: string;
  config_key: string | null;
  stage: string | null;
  from_version: number | null;
  to_version: number | null;
  proposed_by: string;
  proposed_ms: number;
  regression_run_id: string | null;
}

const COLS = `id::text as id, bucket, cycle, title, diff, evidence_refs, status, config_key, stage, from_version, to_version,
  proposed_by, (extract(epoch from proposed_at) * 1000)::float8 as proposed_ms, regression_run_id`;

export async function proposalRow(db: Reader, ws: string, id: string): Promise<ProposalRow | null> {
  const r = await db.query<ProposalRow>(`select ${COLS} from proposals where workspace_id = $1 and id::text = $2`, [ws, id]);
  const p = r.rows[0];
  return p ? { ...p, proposed_ms: Number(p.proposed_ms) } : null;
}

const expired = (p: ProposalRow, nowMs: number) => p.status === "proposed" && nowMs - p.proposed_ms > PROPOSAL_EXPIRY_DAYS * DAY_MS;
const invalid = (message: string): ActionResult<never> => ({ ok: false, code: "invalid", message });

// ---------- create ----------

export interface NewProposal {
  bucket: string;
  cycle: string;
  title: string;
  configKey: string | null;
  diff: DiffLine[];
  evidence: EvidenceRef[];
  nowMs: number;
}

/** Stores one proposal, or refuses it and logs the refusal (LG-1: "refused and logged"). */
export async function createProposal(db: Db, ctx: ActionContext, input: NewProposal): Promise<ActionResult<{ id: string }>> {
  const why = refusalReason({ bucket: input.bucket, configKey: input.configKey, diff: input.diff, title: input.title });
  if (why) {
    await db.writeOnce(`proposal.refused:${ctx.ws}:${input.cycle}:${input.bucket}:${globalThis.crypto.randomUUID()}`, (tx) =>
      auditAppend(tx, {
        ws: ctx.ws,
        actorKind: "agent",
        actorId: ctx.actorId ?? "agent:improver",
        action: "proposal.refused",
        detail: { bucket: input.bucket, configKey: input.configKey, reason: why, paths: (input.diff ?? []).map((d) => d?.path ?? "").slice(0, 20) },
      }),
    );
    return invalid(why);
  }
  const dup = await db.query("select 1 from proposals where workspace_id = $1 and bucket = $2 and cycle = $3", [ctx.ws, input.bucket, input.cycle]);
  if (dup.rows.length) return invalid("There is already a suggestion for this area this week.");
  return runAction(db, ctx, {
    name: "proposal.create",
    idempotencyId: `proposal.create:${ctx.ws}:${input.bucket}:${input.cycle}`,
    run: async (tx) => {
      const r = await tx.query<{ id: string }>(
        `insert into proposals (workspace_id, bucket, cycle, title, diff, evidence_refs, config_key, proposed_by, proposed_at)
         values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, to_timestamp($9 / 1000.0)) returning id::text as id`,
        [ctx.ws, input.bucket, input.cycle, input.title.trim(), JSON.stringify(input.diff), JSON.stringify(input.evidence ?? []), input.configKey, ctx.actorId ?? "agent:improver", input.nowMs],
      );
      return { id: r.rows[0].id };
    },
  });
}

// ---------- weekly cycle ----------

/** The cycle a weekly run fills now: this week from Friday on, last week's on Monday (catch-up), else none. */
export function proposalCycle(nowMs: number, tz: string): string | null {
  const dow = localWeekday(nowMs, tz);
  if (dow >= 5) return weekKey(nowMs, tz);
  if (dow === 1) return previousWeekKey(weekKey(nowMs, tz), tz);
  return null;
}

const PROPOSER_SYSTEM = `You suggest one small improvement for a founder's outbound tool, for one area.
Answer with JSON only: {"bucket": string, "title": string (under 80 characters), "configKey": string | null,
"diff": [{"path": string, "before": string, "after": string}], "evidence": [{"kind": string, "text": string, "n": number}]}.
Never change a cap, ramp, window, threshold, gate or the bulk-approve bar.`;

function parseProposal(text: string | null): Omit<NewProposal, "cycle" | "nowMs"> | null {
  if (!text) return null;
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    const o = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    const diff = Array.isArray(o.diff) ? (o.diff as unknown[]).map((d) => d as DiffLine) : [];
    const evidence = Array.isArray(o.evidence)
      ? (o.evidence as unknown[]).slice(0, 10).map((e) => {
          const x = e as Record<string, unknown>;
          return { kind: String(x.kind ?? "note").slice(0, 40), text: String(x.text ?? "").slice(0, 300), ...(typeof x.n === "number" ? { n: x.n } : {}) };
        })
      : [];
    return {
      bucket: String(o.bucket ?? ""),
      title: String(o.title ?? "").slice(0, 200),
      configKey: o.configKey === null || o.configKey === undefined ? null : String(o.configKey),
      diff,
      evidence,
    };
  } catch {
    return null;
  }
}

/**
 * Creates this cycle's proposals, one per area, when the app is open on or after Friday (caught up
 * on Monday). Idempotent per cycle: a second open or a second tab writes nothing. Each model call
 * is reserved against the cost cap first; when the cap is reached the run stops.
 */
export async function runWeeklyProposals(
  db: Db,
  ws: string,
  opts: { nowMs: number; tz?: string },
  deps: { model: CallModelDeps },
): Promise<{ created: number; cycle: string | null }> {
  const cycle = proposalCycle(opts.nowMs, opts.tz ?? "UTC");
  if (!cycle) return { created: 0, cycle: null };
  const done = await db.query("select 1 from proposals where workspace_id = $1 and cycle = $2 limit 1", [ws, cycle]);
  if (done.rows.length) return { created: 0, cycle };
  const agent: ActionContext = { ws, role: "owner", actorId: "agent:improver" };
  let created = 0;
  for (const bucket of PROPOSAL_BUCKETS) {
    const maxTokens = 800;
    const usd = Math.round(worstCaseCallUsd({ model: modelForTier("mid").id, inputTokens: 1_500, maxTokens }) * 1e6) / 1e6;
    const held = await reserve(db, { ws, kind: "research", usd, nowMs: opts.nowMs, zone: opts.tz ?? "UTC" });
    if (!held.ok) break;
    let text: string | null = null;
    try {
      const r = await callModel(
        { tier: "mid", system: PROPOSER_SYSTEM, messages: [{ role: "user", content: `Area: ${bucket}. Week: ${cycle}.` }], maxTokens },
        deps.model,
      );
      text = r.outcome === "ok" ? r.text : null;
      await settle(db, held.ledgerId, Math.min(usd, r.costUsd ?? usd));
    } catch {
      await release(db, held.ledgerId);
      continue;
    }
    const p = parseProposal(text);
    if (!p || p.bucket !== bucket) continue;
    const r = await createProposal(db, agent, { ...p, cycle, nowMs: opts.nowMs });
    if (r.ok) created++;
  }
  return { created, cycle };
}

// ---------- check and decide ----------

export interface ProposalCheck {
  approveEnabled: boolean;
  reason: string | null;
  liveCostUsd: number;
  regressionRunId: string | null;
}

/** BP-20's regression suite for a proposal: the live cost first, then the run (never over the cap). */
export async function checkProposal(db: Db, ws: string, proposalId: string, deps: { regression: RegressionRunner }): Promise<ProposalCheck> {
  const p = await proposalRow(db, ws, proposalId);
  if (!p) return { approveEnabled: false, reason: "That suggestion isn't there any more.", liveCostUsd: 0, regressionRunId: null };
  if (isIdeaBucket(p.bucket) || !p.config_key) return { approveEnabled: false, reason: "An idea can be copied, never applied.", liveCostUsd: 0, regressionRunId: null };
  // A proposal's change never changes after it is made, so a passing run stays valid for it.
  if (p.regression_run_id) return { approveEnabled: true, reason: null, liveCostUsd: 0, regressionRunId: p.regression_run_id };
  const est = await deps.regression.estimate({ configKey: p.config_key, diff: p.diff });
  if (est.overCostCap) {
    return {
      approveEnabled: false,
      reason: `The safety check would cost about ${formatUsd(est.liveCostUsd)} and that is over today's cost cap. Try again after the cap resets.`,
      liveCostUsd: est.liveCostUsd,
      regressionRunId: null,
    };
  }
  const run = await deps.regression.run({ configKey: p.config_key, diff: p.diff });
  if (!run.passed) {
    return {
      approveEnabled: false,
      reason: `The safety check failed: ${run.failures.join("; ") || "a check case changed its result"}.`,
      liveCostUsd: est.liveCostUsd,
      regressionRunId: run.runId,
    };
  }
  await db.writeInfra(`proposal.regression:${p.id}:${run.runId}`, async (tx) => {
    await tx.query("update proposals set regression_run_id = $2 where id = $1 and status = 'proposed' and regression_run_id is null", [p.id, run.runId]);
  });
  return { approveEnabled: true, reason: null, liveCostUsd: est.liveCostUsd, regressionRunId: run.runId };
}

async function latestConfig(db: Reader, ws: string): Promise<Record<string, unknown> | null> {
  const r = await db.query<Record<string, unknown>>(
    "select * from agent_configs where workspace_id = $1 order by created_at desc, version desc limit 1",
    [ws],
  );
  return r.rows[0] ?? null;
}

/** PROPOSAL.approve: Owner only, never the proposer; regression first; then BP-19's canary. */
export async function approveProposal(
  db: Db,
  ctx: ActionContext,
  input: { proposalId: string; nowMs: number; idempotencyId?: string },
  deps: { regression: RegressionRunner },
): Promise<ActionResult<{ status: string }>> {
  const name = "proposal.approve";
  const idem = input.idempotencyId ?? `${name}:${input.proposalId}`;
  if (ctx.role !== "owner") return runAction(db, ctx, { name, idempotencyId: idem, run: async () => ({ status: "" }) });
  const p = await proposalRow(db, ctx.ws, input.proposalId);
  if (!p) return invalid("That suggestion isn't there any more.");
  if ((ctx.actorId && ctx.actorId === p.proposed_by) || (ctx.actorId ?? "").startsWith("agent:")) {
    return invalid("A change can't be approved by the one who proposed it.");
  }
  if (isIdeaBucket(p.bucket) || !p.config_key) return invalid("An idea can be copied, never applied.");
  if (expired(p, input.nowMs)) {
    await db.writeOnce(`proposal.expire:${p.id}`, async (tx) => {
      await tx.query("update proposals set status = 'expired' where id = $1 and status = 'proposed'", [p.id]);
      await auditAppend(tx, { ws: ctx.ws, actorKind: "system", actorId: "learning", action: "proposal.expired", subject: p.id });
    });
    return invalid("This suggestion expired after 7 days without an answer. Next week brings a new one.");
  }
  if (p.status !== "proposed") return invalid("This suggestion was already decided.");
  const busy = await configCanaryStatus(db, ctx.ws, p.config_key);
  if (busy) return invalid(`Queued behind ${busy.title}: one change at a time for the same part, so we can tell what worked.`);
  const check = await checkProposal(db, ctx.ws, p.id, deps);
  if (!check.approveEnabled) return invalid(check.reason ?? "The safety check didn't pass.");
  const base = await latestConfig(db, ctx.ws);
  if (!base) return invalid("Finish setup first: there is no config to change yet.");
  const stage = String(base.stage);
  const top = await db.query<{ v: number }>("select max(version)::int as v from agent_configs where workspace_id = $1 and stage = $2", [ctx.ws, stage]);
  const fromVersion = Number(base.version);
  const toVersion = Number(top.rows[0].v) + 1;
  const key = p.config_key;
  const next = applyDiff(base[key], key, p.diff);

  // BP-19's canary first, so a refusal there changes nothing; undone if the approval can't be written.
  try {
    await startProposalCanary(db, ctx.ws, { proposalId: p.id, configKey: key, approvedBy: ctx.actorId ?? "owner" });
  } catch {
    return invalid("Another change is already being tried for this part. Try again when it ends.");
  }
  const res = await runAction(db, ctx, {
    name,
    idempotencyId: idem,
    subject: p.id,
    run: async (tx) => {
      const skip = new Set(["id", "version", "created_at", "source", key]);
      const cols = Object.keys(base).filter((c) => !skip.has(c));
      const vals = cols.map((c) => (base[c] !== null && typeof base[c] === "object" && !(base[c] instanceof Date) ? JSON.stringify(base[c]) : base[c]));
      const params = [...vals, toVersion, "edit", JSON.stringify(next)];
      const ph = params.map((_, i) => `$${i + 1}`).join(", ");
      await tx.query(`insert into agent_configs (${[...cols, "version", "source", key].join(", ")}) values (${ph})`, params);
      const moved = await tx.query(
        `update proposals set status = 'canary', stage = $2, from_version = $3, to_version = $4, regression_run_id = $5,
           decided_by = $6, decided_at = to_timestamp($7 / 1000.0)
         where id = $1 and status = 'proposed' returning id`,
        [p.id, stage, fromVersion, toVersion, check.regressionRunId, ctx.actorId ?? "owner", input.nowMs],
      );
      if (!moved.rows.length) throw new Error("This suggestion was already decided.");
      await tx.query(
        `insert into config_changelog (workspace_id, stage, version, config_key, kind, proposal_id, reason, at)
         values ($1, $2, $3, $4, 'apply', $5, $6, to_timestamp($7 / 1000.0))`,
        [ctx.ws, stage, toVersion, key, p.id, p.title.slice(0, 300), input.nowMs],
      );
      return { status: "canary" };
    },
  });
  if (!res.ok || (res.ok && !res.applied && !res.data)) {
    await abandonProposalCanary(db, ctx.ws, p.id, "the approval was not completed");
  }
  return res;
}

/** PROPOSAL.decline: closes the proposal; nothing else changes. */
export async function declineProposal(db: Db, ctx: ActionContext, input: { proposalId: string; nowMs: number; idempotencyId?: string }): Promise<ActionResult<{ status: string }>> {
  const name = "proposal.decline";
  const idem = input.idempotencyId ?? `${name}:${input.proposalId}`;
  if (ctx.role !== "owner") return runAction(db, ctx, { name, idempotencyId: idem, run: async () => ({ status: "" }) });
  const p = await proposalRow(db, ctx.ws, input.proposalId);
  if (!p) return invalid("That suggestion isn't there any more.");
  if (p.status !== "proposed") return invalid("This suggestion was already decided.");
  return runAction(db, ctx, {
    name,
    idempotencyId: idem,
    subject: p.id,
    run: async (tx) => {
      await tx.query(
        "update proposals set status = 'declined', decided_by = $2, decided_at = to_timestamp($3 / 1000.0) where id = $1 and status = 'proposed'",
        [p.id, ctx.actorId ?? "owner", input.nowMs],
      );
      return { status: "declined" };
    },
  });
}

// ---------- read ----------

export interface ProposalView {
  id: string;
  status: string;
  title: string;
  bucket: ProposalBucket;
  applicable: boolean;
  statusText: string | null;
  diff: DiffLine[];
  evidence: EvidenceRef[];
  configKey: string | null;
  share: number | null;
}

export async function proposalView(db: Reader, ws: string, proposalId: string, opts: { nowMs: number }): Promise<ProposalView> {
  const p = await proposalRow(db, ws, proposalId);
  if (!p) throw new Error("no such proposal");
  const status = expired(p, opts.nowMs) ? "expired" : p.status;
  let statusText: string | null = null;
  let share: number | null = null;
  if (status === "proposed" && p.config_key) {
    const busy = await configCanaryStatus(db, ws, p.config_key);
    if (busy && busy.proposalId !== p.id) statusText = `Queued behind ${busy.title}`;
  } else if (status === "canary" && p.config_key) {
    const c = await configCanaryStatus(db, ws, p.config_key);
    share = c?.share ?? null;
    statusText = `Being tried on ${Math.round((share ?? 0) * 100)}% of new drafts (canary)`;
  } else if (status === "kept") statusText = "Kept for every new draft";
  else if (status === "rolled_back") statusText = "Rolled back";
  else if (status === "declined") statusText = "Declined";
  else if (status === "expired") statusText = "Expired without an answer";
  return {
    id: p.id,
    status,
    title: p.title,
    bucket: p.bucket,
    applicable: !isIdeaBucket(p.bucket) && p.config_key !== null,
    statusText,
    diff: p.diff,
    evidence: p.evidence_refs,
    configKey: p.config_key,
    share,
  };
}

export async function listProposals(db: Reader, ws: string, opts: { nowMs: number }): Promise<ProposalView[]> {
  const r = await db.query<{ id: string }>(
    "select id::text as id from proposals where workspace_id = $1 order by (status in ('proposed','canary')) desc, created_at desc limit 20",
    [ws],
  );
  const out: ProposalView[] = [];
  for (const row of r.rows) out.push(await proposalView(db, ws, row.id, opts));
  return out;
}

/** What "Copy this idea" copies: the title, the change and the evidence, as plain text. */
export async function ideaText(db: Reader, ws: string, proposalId: string): Promise<string> {
  const p = await proposalRow(db, ws, proposalId);
  if (!p) return "";
  const lines = [p.title, ...p.diff.map((d) => d.after).filter((x) => x && x !== p.title), ...p.evidence_refs.map((e) => `Evidence: ${e.text}`)];
  return lines.join("\n");
}
