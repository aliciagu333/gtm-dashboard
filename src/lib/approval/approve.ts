/**
 * BP-09 single approval, Undo and the approval view (GC-A1, GC-A2, GC-A6, GC-A9, D410).
 * approveSequence() is the only write path for a single approval: the Owner's click, inside the
 * action wrapper, re-reading and hashing the stored sequence in the transaction (UI-10). The
 * database refuses any approval row written without approval_gate() (GC-A6).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext } from "../db/action";
import { subscribeChanges, type ChangeChannel } from "../db/changes";
import type { SuppressionChecker } from "../contracts/suppression";
import { createSuppressionChecker } from "../suppression/check";
import { storedSequenceHash } from "./hash";
import { loadSequenceFacts, readTx, SENT_STATUSES, type SequenceFacts } from "./facts";
import { canApprove } from "./policy";
import { approvalMessage, approvedToast, type ApprovalCode } from "./feedback";
import { UNUSUAL_LABELS, type UnusualReason } from "./unusual";
import { NEEDS_REVIEW } from "../queue/copy";
import { nowMs as clockNowMs } from "../clock";
import { notifyIn } from "../notify/notify";
import { ONE_DAY_MS, utcDayKey, dayStartMs, weekdayUtc } from "./time";

/** Who is approving: GC-A1 needs a user (never a job or an agent), a click or key, a Google session. */
export interface ApprovalCtx extends ActionContext {
  actorKind: "user" | "job" | "agent";
  gesture: "click" | "key" | null;
  session: { signedIn: boolean; email: string } | null;
}

export type ApprovalResult<T> = { ok: true; data: T | null } | { ok: false; code: ApprovalCode; message: string };

export const RULE_VERSION = "bp09-v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SENT = new Set<string>(SENT_STATUSES);

export class Refusal extends Error {
  constructor(readonly code: ApprovalCode) {
    super(code);
  }
}

export const fail = (code: ApprovalCode): { ok: false; code: ApprovalCode; message: string } => ({ ok: false, code, message: approvalMessage(code) });

/** GC-A1 checked in code before anything is read; the database checks it again (approval_gate). */
export function gateProblem(ctx: ApprovalCtx): boolean {
  return ctx.role !== "owner" || ctx.actorKind !== "user" || (ctx.gesture !== "click" && ctx.gesture !== "key") || !ctx.session?.signedIn;
}

/** A refused attempt is audited (UI-09) and changes nothing else. */
export async function auditDenied(db: Db, ctx: ApprovalCtx, action: string, subject: string | null): Promise<void> {
  await db.writeInfra(`${action}:${crypto.randomUUID()}`, async (tx) => {
    await tx.query("select audit_append($1, $2, $3, $4, $5, $6::jsonb)", [
      ctx.ws,
      ctx.actorKind === "user" ? "user" : ctx.actorKind,
      ctx.actorId ?? null,
      action,
      subject,
      JSON.stringify({ role: ctx.role, gesture: ctx.gesture, signedIn: !!ctx.session?.signedIn }),
    ]);
  });
}

export async function callGate(tx: PgClient, ctx: ApprovalCtx): Promise<void> {
  await tx.query("select approval_gate($1::uuid, $2, $3, $4, $5)", [ctx.ws, ctx.actorKind, ctx.gesture, !!ctx.session?.signedIn, ctx.role]);
}

const isUniqueViolation = (e: unknown): boolean => {
  const x = e as { code?: string; message?: string };
  return x?.code === "23505" || /duplicate key|unique/i.test(x?.message ?? "");
};

/** The checks every approval path makes on stored facts (inside the transaction). */
export async function checkApprovable(
  q: Pick<PgClient, "query">,
  f: SequenceFacts | null,
  version: number,
  suppression: SuppressionChecker,
  opts: { requireEvidence: boolean },
): Promise<SequenceFacts> {
  if (!f) throw new Refusal("not_found");
  if (f.live) throw new Refusal("already_approved");
  if (f.version !== version) throw new Refusal("stale_version");
  if (f.state === "sent") throw new Refusal("already_sent");
  if (f.state !== "ready" && f.state !== "blocked_after_edit") {
    // A draft that cannot carry the real footer yet (no legal identity: a first-value preview,
    // BP-10) is refused with the footer reason, so the founder knows what to do (F-S3-02).
    const legal = await q.query("select 1 from legal_identity where workspace_id = $1", [f.ws]);
    throw new Refusal(legal.rows.length === 0 ? "footer_missing" : "not_ready");
  }
  if (opts.requireEvidence && f.unusual.length > 0 && !f.evidenceOpened) throw new Refusal("evidence_not_opened");
  for (const s of f.steps) {
    if (SENT.has(s.status) || s.channel !== "email") continue;
    if (!s.email || (s.emailStatus !== "valid" && s.emailStatus !== "founder_confirmed")) throw new Refusal("email_invalid");
    if (await suppression.isSuppressed(f.ws, { email: s.email })) throw new Refusal("suppressed");
  }
  // BP-25: holds, checked last so a card that fails a check above is named for that check. Bulk
  // turns these two into "held back" rows (HOLD_LABELS); single approval refuses with the reason.
  // The database refuses the approval row as well when the disconfirming answer is missing (D583).
  if (f.snoozed) throw new Refusal("snoozed");
  if (f.againstMissing) throw new Refusal("disconfirm_missing");
  return f;
}

/** Inside the transaction, after the gate: one approval row, every unsent step approved, the account approved. */
export async function writeApproval(
  tx: PgClient,
  ctx: ApprovalCtx,
  f: SequenceFacts,
  how: { method: "single" | "bulk"; batchId: string | null },
): Promise<{ approvalId: string; contentHash: string }> {
  await callGate(tx, ctx);
  const contentHash = await storedSequenceHash(tx, f.sequenceId);
  const a = await tx.query<{ id: string }>(
    `insert into approvals (workspace_id, subject_type, subject_id, subject_version, approver_id, method, bulk_batch_id, content_hash, rule_version)
     values ($1, 'sequence', $2, $3, $4, $5, $6, $7, $8) returning id`,
    [ctx.ws, f.sequenceId, f.version, ctx.actorId ?? null, how.method, how.batchId, contentHash, RULE_VERSION],
  );
  // A step blocked by an edit passes through ready first, so the footer guard (GC-F1) checks the
  // edited body before it can be approved again; a missing footer refuses the approval.
  try {
    await tx.query("update sequence_steps set status = 'ready' where sequence_id = $1 and status = 'blocked'", [f.sequenceId]);
  } catch (e) {
    if (e instanceof Error && /GC-F1/.test(e.message)) throw new Refusal("footer_missing");
    throw e;
  }
  await tx.query("update sequence_steps set status = 'approved' where sequence_id = $1 and status = 'ready'", [f.sequenceId]);
  await tx.query("update sequences set status = 'approved', content_hash = $2 where id = $1", [f.sequenceId, contentHash]);
  if (f.accountStatus === "awaiting_owner") await tx.query("update accounts set status = 'approved' where id = $1", [f.accountId]);
  // The verdict for learning (one per card version, BP-08's table) and the append-only event.
  await tx.query(
    `insert into review_actions (workspace_id, subject_type, subject_id, subject_version, verdict, opened_evidence, actor_id)
     values ($1, 'step', $2, $3, 'approve', false, $4)
     on conflict on constraint review_actions_one_verdict do update set verdict = 'approve' where review_actions.verdict is null`,
    [ctx.ws, f.sequenceId, f.version, ctx.actorId ?? null],
  );
  await tx.query(
    "insert into events (workspace_id, type, account_id, actor_kind, actor_id, subject, payload, source) values ($1, 'approve', $2, 'user', $3, $4, $5::jsonb, 'bp-09')",
    [ctx.ws, f.accountId, ctx.actorId ?? null, `sequence:${f.sequenceId}`, JSON.stringify({ method: how.method, version: f.version })],
  );
  // One in-app notification (D410). Names only, never a message body.
  const person = f.steps.find((s) => s.personName)?.personName ?? null;
  await notifyIn(tx, {
    ws: ctx.ws,
    type: "approval",
    realtime: false,
    payload: { title: `Approved: ${f.name}`, accountId: f.accountId, sequenceId: f.sequenceId, person, method: how.method, link: `/accounts/view?id=${f.accountId}` },
  });
  return { approvalId: a.rows[0].id, contentHash };
}

// ---- the first send time named in the toast (BP-12a schedules for real) ---------------------
const ZONES: Record<string, string> = { us: "America/New_York", uk: "Europe/London", eu: "Europe/Berlin", ca: "America/Toronto" };
export const zoneForRegion = (region: string | null): string => ZONES[(region ?? "").toLowerCase()] ?? "America/New_York";

function zoneOffsetMs(zone: string, atMs: number): number {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(atMs);
  const g = (t: string) => Number(p.find((x) => x.type === t)?.value);
  return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - (atMs - (atMs % 1000));
}

/** The next weekday at 9:10 am in the recipient's zone, `dayOffset` days on. */
export function firstSendAt(nowMs: number, zone: string, dayOffset = 0): number {
  let day = dayStartMs(utcDayKey(nowMs + zoneOffsetMs(zone, nowMs))) + (1 + dayOffset) * ONE_DAY_MS;
  while (weekdayUtc(day) === 0 || weekdayUtc(day) === 6) day += ONE_DAY_MS;
  const wall = day + (9 * 60 + 10) * 60_000;
  const guess = wall - zoneOffsetMs(zone, wall);
  return wall - zoneOffsetMs(zone, guess);
}

export function toastFor(f: SequenceFacts, nowMs: number): string {
  const first = f.steps.find((s) => !SENT.has(s.status)) ?? f.steps[0];
  return approvedToast({ personName: first?.personName ?? "them", firstSendAtMs: firstSendAt(nowMs, zoneForRegion(first?.region ?? null), 0), zone: zoneForRegion(first?.region ?? null) });
}

// ---- DECK.approve ----------------------------------------------------------------------
export async function approveSequence(
  db: Db,
  ctx: ApprovalCtx,
  input: { sequenceId: string; version: number; nowMs?: number; idempotencyId?: string },
  deps: { suppression?: SuppressionChecker } = {},
): Promise<ApprovalResult<{ approvalId: string; toast: string }>> {
  // Only the id and the version are read from the client (UI-10); any content it sends is ignored.
  const sequenceId = String(input?.sequenceId ?? "");
  const version = Number(input?.version);
  const nowMs = typeof input?.nowMs === "number" ? input.nowMs : clockNowMs();
  if (gateProblem(ctx)) {
    await auditDenied(db, ctx, "approval.sequence.denied", UUID.test(sequenceId) ? `sequence:${sequenceId}` : null);
    return fail("forbidden");
  }
  if (!UUID.test(sequenceId) || !Number.isInteger(version)) return fail("not_found");
  try {
    const r = await runAction(db, ctx, {
      name: "approval.sequence",
      idempotencyId: input.idempotencyId ?? `approval.sequence:${crypto.randomUUID()}`,
      subject: `sequence:${sequenceId}`,
      run: async (tx) => {
        await tx.query("select id from sequences where id = $1 for update", [sequenceId]);
        // The suppression check reads inside this transaction (BP-05a's is_suppressed), unless injected.
        const suppression = deps.suppression ?? createSuppressionChecker(tx);
        const f = await checkApprovable(tx, await loadSequenceFacts(tx, ctx.ws, sequenceId), version, suppression, { requireEvidence: true });
        const w = await writeApproval(tx, ctx, f, { method: "single", batchId: null });
        return { approvalId: w.approvalId, toast: toastFor(f, nowMs) };
      },
    });
    if (!r.ok) return r.code === "forbidden" ? fail("forbidden") : { ok: false, code: "failed", message: r.message };
    if (!r.applied) return fail("already_approved");
    return { ok: true, data: r.data };
  } catch (e) {
    if (e instanceof Refusal) return fail(e.code);
    if (isUniqueViolation(e)) return fail("already_approved");
    throw e;
  }
}

// ---- DECK.undo -------------------------------------------------------------------------
export async function undoApproval(db: Db, ctx: ApprovalCtx, input: { sequenceId: string; nowMs?: number }): Promise<ApprovalResult<{ message: string }>> {
  const sequenceId = String(input?.sequenceId ?? "");
  if (ctx.role !== "owner" || ctx.actorKind !== "user" || !ctx.session?.signedIn) {
    await auditDenied(db, ctx, "approval.undo.denied", UUID.test(sequenceId) ? `sequence:${sequenceId}` : null);
    return fail("forbidden");
  }
  if (!UUID.test(sequenceId)) return fail("not_found");
  try {
    const r = await runAction(db, ctx, {
      name: "approval.undo",
      idempotencyId: `approval.undo:${crypto.randomUUID()}`,
      subject: `sequence:${sequenceId}`,
      run: async (tx) => {
        await tx.query("select id from sequences where id = $1 for update", [sequenceId]);
        const f = await loadSequenceFacts(tx, ctx.ws, sequenceId);
        if (!f) throw new Refusal("not_found");
        if (!f.live) throw new Refusal("not_approved");
        await undoInTx(tx, f, "undo");
        return { message: NEEDS_REVIEW };
      },
    });
    if (!r.ok) return r.code === "forbidden" ? fail("forbidden") : { ok: false, code: "failed", message: r.message };
    return { ok: true, data: r.data };
  } catch (e) {
    if (e instanceof Refusal) return fail(e.code);
    throw e;
  }
}

/** GC-A9: Undo only before the first send; the steps go back to ready ("Needs review"). */
export async function undoInTx(tx: PgClient, f: SequenceFacts, reason: string): Promise<void> {
  if (f.steps.some((s) => SENT.has(s.status))) throw new Refusal("already_sent");
  // D472 (UI-43): an email handed to the outbox counts as sent even before the scheduler marks
  // its step (queued, sending, sent or send_unknown can never be recalled).
  const handed = await tx.query<{ n: number }>(
    `select count(*)::int as n from sends x join sequence_steps st on st.id = x.step_id
      where st.sequence_id = $1 and x.status in ('queued','sending','sent','send_unknown')`,
    [f.sequenceId],
  );
  if (Number(handed.rows[0]?.n ?? 0) > 0) throw new Refusal("already_sent");
  await tx.query("update approvals set undone_at = now(), void_reason = $2 where subject_type = 'sequence' and subject_id = $1 and undone_at is null", [f.sequenceId, reason]);
  await tx.query("update sequence_steps set status = 'ready' where sequence_id = $1 and status in ('approved','scheduled','blocked','preflight','to_paste')", [f.sequenceId]);
  await tx.query("update sequences set status = 'ready' where id = $1 and status = 'approved'", [f.sequenceId]);
  if (f.accountStatus === "approved") await tx.query("update accounts set status = 'awaiting_owner' where id = $1", [f.accountId]);
  // The card returns to Needs review: the approve verdict is cleared (opened_evidence stays).
  await tx.query("update review_actions set verdict = null where subject_id = $1 and verdict = 'approve'", [f.sequenceId]);
}

// ---- DECK.evidence.open ----------------------------------------------------------------
export async function markEvidenceOpened(db: Db, ctx: ActionContext, input: { sequenceId: string }): Promise<ApprovalResult<null>> {
  const sequenceId = String(input?.sequenceId ?? "");
  if (!UUID.test(sequenceId)) return fail("not_found");
  const r = await runAction(db, ctx, {
    name: "deck.evidence.open",
    idempotencyId: `deck.evidence.open:${crypto.randomUUID()}`,
    subject: `sequence:${sequenceId}`,
    run: async (tx) => {
      const v = await tx.query<{ version: number }>("select version from sequences where id = $1 and workspace_id = $2", [sequenceId, ctx.ws]);
      if (!v.rows[0]) throw new Refusal("not_found");
      await tx.query(
        `insert into review_actions (workspace_id, subject_type, subject_id, subject_version, verdict, opened_evidence, actor_id)
         values ($1, 'step', $2, $3, null, true, $4)
         on conflict on constraint review_actions_one_verdict do update set opened_evidence = true`,
        [ctx.ws, sequenceId, v.rows[0].version, ctx.actorId ?? null],
      );
      return null;
    },
  }).catch((e) => {
    if (e instanceof Refusal) return fail(e.code);
    throw e;
  });
  if (!r.ok) return r.code === "forbidden" ? fail("forbidden") : { ok: false, code: r.code === "not_found" ? "not_found" : "failed", message: r.message };
  return { ok: true, data: null };
}

// ---- the approval view (the card, the account page, a second tab) ---------------------
export interface DiffRow {
  stepNo: number;
  before: string;
  after: string;
}

export interface ApprovalView {
  sequenceId: string;
  accountId: string;
  version: number;
  company: string;
  personName: string | null;
  statusWords: string;
  approved: boolean;
  canUndo: boolean;
  needsReapproval: boolean;
  diff: DiffRow[];
  unusual: UnusualReason[];
  unusualLabels: string[];
  evidenceOpened: boolean;
  approveEnabled: boolean;
  disabledReason: string | null;
  changedNotice: string | null;
}

/** Steps whose text changed after sequence version `from`, with the text before and now. */
export async function diffSince(q: Pick<PgClient, "query">, sequenceId: string, from: number): Promise<DiffRow[]> {
  const r = await q.query<{ step_no: number; before: string | null; after: string | null }>(
    `select st.step_no,
            (select m.subject || E'\\n\\n' || m.body from message_bodies m where m.step_id = st.id and (m.seq_version is null or m.seq_version <= $2)
              order by m.version desc, m.created_at desc, m.id desc limit 1) as before,
            (select m.subject || E'\\n\\n' || m.body from message_bodies m where m.step_id = st.id
              order by m.version desc, m.created_at desc, m.id desc limit 1) as after
       from sequence_steps st
      where st.sequence_id = $1 and exists (select 1 from message_bodies m where m.step_id = st.id and m.seq_version > $2)
      order by st.step_no`,
    [sequenceId, from],
  );
  return r.rows.map((x) => ({ stepNo: Number(x.step_no), before: x.before ?? "", after: x.after ?? "" }));
}

export async function getApprovalView(db: Pick<PgClient, "query">, ws: string, sequenceId: string, opts: { role?: ActionContext["role"]; shownVersion?: number } = {}): Promise<ApprovalView> {
  return readTx(db, (q) => approvalViewIn(q, ws, sequenceId, opts));
}

async function approvalViewIn(db: Pick<PgClient, "query">, ws: string, sequenceId: string, opts: { role?: ActionContext["role"]; shownVersion?: number }): Promise<ApprovalView> {
  const f = await loadSequenceFacts(db, ws, sequenceId);
  if (!f) throw new Error("sequence not found");
  const last = await db.query<{ subject_version: number; undone_at: string | null; void_reason: string | null }>(
    "select subject_version, undone_at::text as undone_at, void_reason from approvals where subject_type = 'sequence' and subject_id = $1 order by created_at desc, id desc limit 1",
    [sequenceId],
  );
  const lastA = last.rows[0];
  const needsReapproval = !f.live && !!lastA?.undone_at && /^edit/.test(lastA.void_reason ?? "");
  const from = opts.shownVersion ?? (needsReapproval ? Number(lastA.subject_version) : f.version);
  const diff = from < f.version ? await diffSince(db, sequenceId, from) : [];
  const policy = canApprove({ role: opts.role ?? "owner" }, { state: f.state, unusual: f.unusual, evidenceOpened: f.evidenceOpened });
  // BP-25: a snoozed account, or a card without What argues against, cannot be approved yet.
  const hold = !policy.allowed || f.live ? null : f.snoozed ? "snoozed" : f.againstMissing ? "disconfirm_missing" : null;
  const allowed = hold ? { allowed: false as const, reason: approvalMessage(hold) } : policy;
  return {
    sequenceId,
    accountId: f.accountId,
    version: f.version,
    company: f.company,
    personName: f.steps.find((s) => s.personName)?.personName ?? null,
    statusWords: f.live ? "Approved" : needsReapproval ? "Changed after approval. Review again" : NEEDS_REVIEW,
    approved: !!f.live,
    canUndo: !!f.live && !f.steps.some((s) => SENT.has(s.status)),
    needsReapproval,
    diff,
    unusual: f.unusual,
    unusualLabels: f.unusual.map((u) => UNUSUAL_LABELS[u]),
    evidenceOpened: f.evidenceOpened,
    approveEnabled: allowed.allowed,
    disabledReason: allowed.allowed ? null : allowed.reason,
    changedNotice: opts.shownVersion !== undefined && opts.shownVersion !== f.version ? approvalMessage("stale_version") : null,
  };
}

/** A tab keeps its card in step with every committed change (UI-51, UI-52). */
export function watchApprovalView(
  db: Pick<PgClient, "query">,
  ws: string,
  sequenceId: string,
  opts: { shownVersion: number; channel?: ChangeChannel },
  onView: (v: ApprovalView) => void,
): () => void {
  let stopped = false;
  let running: Promise<void> = Promise.resolve();
  const refresh = () => {
    running = running.then(async () => {
      if (stopped) return;
      try {
        const v = await getApprovalView(db, ws, sequenceId, { shownVersion: opts.shownVersion });
        if (!stopped) onView(v);
      } catch {
        // the sequence is gone; the next notice tries again
      }
    });
  };
  const stop = subscribeChanges(() => refresh(), opts.channel ? { channel: opts.channel } : {});
  refresh();
  return () => {
    stopped = true;
    stop();
  };
}
