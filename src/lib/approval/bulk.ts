/**
 * BP-09 Approve all (F-S3-17, GC-A4, GC-A5, DB-39, DB-46, UI-58). The summary always comes first
 * (a draft bulk_batches row, nothing approved); confirm approves each account in its own
 * transaction, so a failing account is excluded and named and none is half-approved. Replies are
 * never bulk-approved (GC-A3). Only the Owner's click opens or confirms it (GC-A1).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction } from "../db/action";
import { nowMs as clockNowMs } from "../clock";
import { utcDayKey } from "./time";
import { createSuppressionChecker } from "../suppression/check";
import { loadSequenceFacts, loadBulkFacts, readTx, type SequenceFacts } from "./facts";
import { bulkEligibility, planStarts, addDays, HOLD_LABELS, HOLD_REFUSALS, INELIGIBLE_LABELS } from "./rules";
import { auditDenied, checkApprovable, fail, gateProblem, Refusal, undoInTx, writeApproval, type ApprovalCtx, type ApprovalResult } from "./approve";

type Q = Pick<PgClient, "query">;

export interface BulkItem {
  kind: "sequence" | "reply";
  id: string;
}

export interface BulkEntry {
  accountId: string;
  sequenceId: string;
  version: number;
  company: string;
  name: string;
  people: Array<{ name: string }>;
  emails: number;
  linkedin: number;
  start: string;
}

export interface HeldEntry {
  accountId: string;
  sequenceId: string;
  company: string;
  name: string;
  reasons: string[];
  label: string;
}

export interface ExcludedEntry {
  id: string;
  kind: "sequence" | "reply";
  accountId: string | null;
  company: string | null;
  reason: string;
  label: string;
}

export interface BulkSummary {
  batchId: string;
  eligible: BulkEntry[];
  heldBack: HeldEntry[];
  excluded: ExcludedEntry[];
  totals: { companies: number; people: number; emails: number; linkedin: number };
  cap: number;
  perDay: Record<string, number>;
  firstStart: string;
  lastStart: string;
  buttonLabel: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const label = (r: string): string => (HOLD_LABELS as Record<string, string>)[r] ?? (INELIGIBLE_LABELS as Record<string, string>)[r] ?? r;

interface Evaluated {
  eligible: Array<{ f: SequenceFacts }>;
  heldBack: HeldEntry[];
  excluded: ExcludedEntry[];
}

/** Read-only: which of the candidates pass the bulk bar right now. */
async function evaluate(db0: Q, ws: string, nowMs: number, items?: BulkItem[]): Promise<Evaluated> {
  return readTx(db0, (db) => evaluateIn(db, ws, nowMs, items));
}

async function evaluateIn(db: Q, ws: string, nowMs: number, items?: BulkItem[]): Promise<Evaluated> {
  let candidates: BulkItem[];
  if (items) {
    candidates = items.filter((i) => i && (i.kind === "sequence" || i.kind === "reply") && UUID.test(String(i.id)));
  } else {
    const r = await db.query<{ id: string }>(
      `select s.id from sequences s join accounts a on a.id = s.account_id
        where s.workspace_id = $1 and s.status in ('draft','ready') and a.status = 'awaiting_owner'
        order by a.name, s.id`,
      [ws],
    );
    candidates = r.rows.map((x) => ({ kind: "sequence" as const, id: x.id }));
  }
  const out: Evaluated = { eligible: [], heldBack: [], excluded: [] };
  const suppression = createSuppressionChecker(db);
  for (const c of candidates) {
    if (c.kind === "reply") {
      const r = await db.query<{ account_id: string | null; domain_norm: string | null }>(
        "select r.account_id, a.domain_norm from replies r left join accounts a on a.id = r.account_id where r.id = $1 and r.workspace_id = $2",
        [c.id, ws],
      );
      out.excluded.push({ id: c.id, kind: "reply", accountId: r.rows[0]?.account_id ?? null, company: r.rows[0]?.domain_norm ?? null, reason: "reply", label: label("reply") });
      continue;
    }
    const f = await loadSequenceFacts(db, ws, c.id);
    if (!f) {
      out.excluded.push({ id: c.id, kind: "sequence", accountId: null, company: null, reason: "not_ready", label: label("not_ready") });
      continue;
    }
    const exclude = (reason: string) => out.excluded.push({ id: c.id, kind: "sequence", accountId: f.accountId, company: f.company, reason, label: label(reason) });
    if (f.live || f.accountStatus !== "awaiting_owner" || f.state !== "ready") {
      exclude("not_ready");
      continue;
    }
    try {
      await checkApprovable(db, f, f.version, suppression, { requireEvidence: false });
    } catch (e) {
      if (e instanceof Refusal && HOLD_REFUSALS.has(e.code)) {
        out.heldBack.push({ accountId: f.accountId, sequenceId: f.sequenceId, company: f.company, name: f.name, reasons: [e.code], label: label(e.code) });
        continue;
      }
      if (e instanceof Refusal) {
        exclude(e.code);
        continue;
      }
      throw e;
    }
    const e = bulkEligibility(await loadBulkFacts(db, f, nowMs));
    if (e.ineligible.length > 0) exclude(e.ineligible[0]);
    else if (e.held.length > 0) out.heldBack.push({ accountId: f.accountId, sequenceId: f.sequenceId, company: f.company, name: f.name, reasons: e.held, label: e.held.map(label).join("; ") });
    else out.eligible.push({ f });
  }
  return out;
}

/** BULK.open is shown only with 2 or more eligible accounts. */
export async function bulkAvailable(db: Q, ws: string, opts: { nowMs: number }): Promise<boolean> {
  return (await evaluate(db, ws, opts.nowMs)).eligible.length >= 2;
}

async function mailboxCap(db: Q, ws: string): Promise<number> {
  const r = await db.query<{ cap: number }>("select min(daily_cap)::int as cap from mailboxes where workspace_id = $1", [ws]);
  const cap = r.rows[0]?.cap;
  // ≤30 a day per mailbox, ramping from 10 (fixed rule); no mailbox yet = the ramp's first day.
  return Math.min(30, Math.max(1, cap === null || cap === undefined ? 10 : Number(cap)));
}

async function plannedPerDay(db: Q, ws: string): Promise<Record<string, number>> {
  const r = await db.query<{ day: string; n: number }>(
    `select to_char(scheduled_for at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as n from sequence_steps
      where workspace_id = $1 and channel = 'email' and scheduled_for is not null and status in ('approved','scheduled','preflight')
      group by 1`,
    [ws],
  );
  return Object.fromEntries(r.rows.map((x) => [x.day, Number(x.n)]));
}

const isEmail = (ch: string) => ch === "email";

// ---- BULK.open: the summary, always first ----------------------------------------------
export async function openBulkSummary(db: Db, ctx: ApprovalCtx, input: { nowMs: number; items?: BulkItem[] }): Promise<ApprovalResult<BulkSummary>> {
  if (gateProblem(ctx)) {
    await auditDenied(db, ctx, "approval.bulk.open.denied", null);
    return fail("forbidden");
  }
  const nowMs = typeof input?.nowMs === "number" ? input.nowMs : clockNowMs();
  const { ev, cap, used } = await readTx(db, async (q) => ({
    ev: await evaluateIn(q, ctx.ws, nowMs, input?.items),
    cap: await mailboxCap(q, ctx.ws),
    used: await plannedPerDay(q, ctx.ws),
  }));
  const startDay = addDays(utcDayKey(nowMs), 1);
  const plan = planStarts({
    accounts: ev.eligible.map(({ f }) => ({ id: f.accountId, emailOffsets: f.steps.filter((s) => isEmail(s.channel)).map((s) => s.dayOffset) })),
    cap,
    startDay,
    used,
  });
  const eligible: BulkEntry[] = ev.eligible.map(({ f }) => ({
    accountId: f.accountId,
    sequenceId: f.sequenceId,
    version: f.version,
    company: f.company,
    name: f.name,
    people: [...new Map(f.steps.filter((s) => s.personId).map((s) => [s.personId, { name: s.personName ?? "" }])).values()],
    emails: f.steps.filter((s) => isEmail(s.channel)).length,
    linkedin: f.steps.filter((s) => !isEmail(s.channel)).length,
    start: plan.starts[f.accountId],
  }));
  const totals = {
    companies: eligible.length,
    people: new Set(ev.eligible.flatMap(({ f }) => f.steps.map((s) => s.personId).filter(Boolean))).size,
    emails: eligible.reduce((n, e) => n + e.emails, 0),
    linkedin: eligible.reduce((n, e) => n + e.linkedin, 0),
  };
  const r = await runAction(db, ctx, {
    name: "approval.bulk.open",
    idempotencyId: `approval.bulk.open:${crypto.randomUUID()}`,
    subject: "bulk",
    run: async (tx) => {
      const b = await tx.query<{ id: string }>(
        "insert into bulk_batches (workspace_id, status, summary, held_back, approver_id) values ($1, 'draft', $2::jsonb, $3::jsonb, $4) returning id",
        [
          ctx.ws,
          // Ids, versions and counts only: never a message body.
          JSON.stringify({ items: eligible.map((e) => ({ accountId: e.accountId, sequenceId: e.sequenceId, version: e.version, company: e.company, start: e.start })), totals, cap, firstStart: plan.firstStart, lastStart: plan.lastStart }),
          JSON.stringify(ev.heldBack.map((h) => ({ accountId: h.accountId, company: h.company, reasons: h.reasons }))),
          ctx.actorId ?? null,
        ],
      );
      return b.rows[0].id;
    },
  });
  if (!r.ok) return r.code === "forbidden" ? fail("forbidden") : { ok: false, code: "failed", message: r.message };
  return {
    ok: true,
    data: {
      batchId: r.data!,
      eligible,
      heldBack: ev.heldBack,
      excluded: ev.excluded,
      totals,
      cap,
      perDay: plan.perDay,
      firstStart: plan.firstStart,
      lastStart: plan.lastStart,
      buttonLabel: `Approve ${eligible.length}`,
    },
  };
}

interface BatchRow {
  status: string;
  summary: { items?: Array<{ accountId: string; sequenceId: string; version: number; company: string }> };
  held_back: unknown[];
}

async function loadBatch(db: Q, ws: string, batchId: string): Promise<BatchRow | null> {
  if (!UUID.test(String(batchId))) return null;
  const r = await db.query<BatchRow>("select status, summary, held_back from bulk_batches where id = $1 and workspace_id = $2", [batchId, ws]);
  return r.rows[0] ?? null;
}

// ---- BULK.confirm: one approval per account, all or nothing per account ----------------
export async function confirmBulk(
  db: Db,
  ctx: ApprovalCtx,
  input: { batchId: string; nowMs?: number },
): Promise<ApprovalResult<{ approved: string[]; excluded: Array<{ accountId: string; company: string; reason: string; label: string }>; message: string }>> {
  if (gateProblem(ctx)) {
    await auditDenied(db, ctx, "approval.bulk.confirm.denied", input?.batchId ? `bulk:${input.batchId}` : null);
    return fail("forbidden");
  }
  const nowMs = typeof input?.nowMs === "number" ? input.nowMs : clockNowMs();
  const batch = await loadBatch(db, ctx.ws, input?.batchId);
  if (!batch || batch.status !== "draft") return fail("batch_closed");
  const approved: string[] = [];
  const excluded: Array<{ accountId: string; company: string; reason: string; label: string }> = [];
  for (const item of batch.summary.items ?? []) {
    try {
      const r = await runAction(db, ctx, {
        name: "approval.bulk",
        idempotencyId: `approval.bulk:${input.batchId}:${item.sequenceId}`,
        subject: `sequence:${item.sequenceId}`,
        run: async (tx) => {
          await tx.query("select id from sequences where id = $1 for update", [item.sequenceId]);
          const f = await checkApprovable(tx, await loadSequenceFacts(tx, ctx.ws, item.sequenceId), item.version, createSuppressionChecker(tx), { requireEvidence: false });
          // The bar is checked again at confirm (DB-46): anything that changed is excluded and named.
          const e = bulkEligibility(await loadBulkFacts(tx, f, nowMs));
          if (!e.eligible) throw new Refusal("not_eligible");
          await writeApproval(tx, ctx, f, { method: "bulk", batchId: input.batchId });
        },
      });
      if (r.ok && r.applied) approved.push(item.accountId);
      else if (!r.ok) excluded.push({ accountId: item.accountId, company: item.company, reason: r.code, label: r.message });
    } catch (e) {
      if (e instanceof Refusal) {
        excluded.push({ accountId: item.accountId, company: item.company, reason: e.code, label: label(e.code) });
        continue;
      }
      excluded.push({ accountId: item.accountId, company: item.company, reason: "failed", label: "Not approved. Something went wrong." });
    }
  }
  const held = Array.isArray(batch.held_back) ? batch.held_back.length : 0;
  const message = `${approved.length} approved, ${held} held back`;
  await runAction(db, ctx, {
    name: "approval.bulk.confirm",
    idempotencyId: `approval.bulk.confirm:${input.batchId}`,
    subject: `bulk:${input.batchId}`,
    run: async (tx) => {
      await tx.query("update bulk_batches set status = 'confirmed', confirmed_at = now(), summary = summary || $2::jsonb where id = $1 and status = 'draft'", [
        input.batchId,
        JSON.stringify({ approved, excluded: excluded.map((x) => ({ accountId: x.accountId, company: x.company, reason: x.reason })) }),
      ]);
    },
  });
  return { ok: true, data: { approved, excluded, message } };
}

// ---- BULK.cancel / Esc: nothing approved ------------------------------------------------
export async function cancelBulk(db: Db, ctx: ApprovalCtx, input: { batchId: string }): Promise<ApprovalResult<null>> {
  if (ctx.role !== "owner" || ctx.actorKind !== "user") return fail("forbidden");
  const batch = await loadBatch(db, ctx.ws, input?.batchId);
  if (!batch || batch.status !== "draft") return fail("batch_closed");
  const r = await runAction(db, ctx, {
    name: "approval.bulk.cancel",
    idempotencyId: `approval.bulk.cancel:${input.batchId}`,
    subject: `bulk:${input.batchId}`,
    run: async (tx) => {
      await tx.query("update bulk_batches set status = 'cancelled', cancelled_at = now() where id = $1 and status = 'draft'", [input.batchId]);
    },
  });
  return r.ok ? { ok: true, data: null } : fail("forbidden");
}

// ---- Undo by batch: reverts exactly the batch's accounts (before each one's first send) --
export async function undoBulk(db: Db, ctx: ApprovalCtx, input: { batchId: string; nowMs?: number }): Promise<ApprovalResult<{ undone: number; kept: number }>> {
  if (ctx.role !== "owner" || ctx.actorKind !== "user" || !ctx.session?.signedIn) {
    await auditDenied(db, ctx, "approval.bulk.undo.denied", input?.batchId ? `bulk:${input.batchId}` : null);
    return fail("forbidden");
  }
  if (!UUID.test(String(input?.batchId))) return fail("not_found");
  const live = await db.query<{ subject_id: string }>(
    "select subject_id from approvals where workspace_id = $1 and bulk_batch_id = $2 and undone_at is null",
    [ctx.ws, input.batchId],
  );
  let undone = 0;
  let kept = 0;
  for (const row of live.rows) {
    try {
      const r = await runAction(db, ctx, {
        name: "approval.bulk.undo",
        idempotencyId: `approval.bulk.undo:${input.batchId}:${row.subject_id}:${crypto.randomUUID()}`,
        subject: `sequence:${row.subject_id}`,
        run: async (tx) => {
          await tx.query("select id from sequences where id = $1 for update", [row.subject_id]);
          const f = await loadSequenceFacts(tx, ctx.ws, row.subject_id);
          if (!f || !f.live || f.live.bulk_batch_id !== input.batchId) return;
          await undoInTx(tx, f, "undo: batch");
        },
      });
      if (r.ok) undone++;
    } catch (e) {
      if (e instanceof Refusal) {
        kept++; // already sent: that account keeps going (GC-A9)
        continue;
      }
      throw e;
    }
  }
  return { ok: true, data: { undone, kept } };
}
