/**
 * Send controls (BP-12b; F-S4-03, F-S4-10, GC-I2, UI-54, D460, D461): pause and resume for the
 * workspace and each mailbox, Undo before the first send, the approval confirmation, the status
 * strip and "What sends next". Every change goes through the action wrapper (Owner only in v1,
 * one audit row each: send.pause, send.resume, send.undo). Pause is read from the primary
 * database on every call, never a cache (DB-47); no screen says "Sending" while paused (UI-54).
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import type { OperatorCheck } from "@/lib/ops/operator-status";
import { formatSendTime, localParts, recipientZone, zonedTime } from "@/lib/schedule/window";
import { scheduleApproved, HOLD_REASONS } from "@/lib/schedule/scheduler";
import { undoApproval, type ApprovalCtx } from "./upstream";
import { FOUNDER_ADDRESS_SETTING } from "@/lib/manual/actions";
import { NotBuiltError } from "@/lib/contracts/providers";
import { pendingPauseRequest, PAUSE_FILE_MESSAGES } from "./pause-file";

export const CONTROL_MESSAGES = {
  healthResume: "Only the Owner can resume, after the checklist",
  alreadySent: "Already sent — it can't be recalled",
  notBuilt: "Undo isn't available yet — approvals are still being set up",
  stopped: "Sending stopped by the operator",
  paused: "Paused — nothing goes out until you resume",
  killed: "Paused by the kill switch — nothing goes out until you resume",
  idle: "Nothing scheduled",
} as const;

const toMs = (v: unknown): number | null => (v === null || v === undefined ? null : typeof v === "string" ? Date.parse(v) : (v as Date).getTime());
const PAUSE_REASON = HOLD_REASONS.paused;

interface PauseInput {
  idempotencyId: string;
  nowMs: number;
}

/** "Pause sending" for the whole workspace: scheduled steps are held at once (F-S4-10). */
export async function pauseWorkspace(db: Db, ctx: ActionContext, i: PauseInput): Promise<ActionResult<{ pausedAtMs: number }>> {
  return runAction(db, ctx, {
    name: "send.pause",
    idempotencyId: i.idempotencyId,
    subject: ctx.ws,
    run: async (tx) => {
      await tx.query("update workspaces set paused_at = coalesce(paused_at, now()), paused_reason = coalesce(paused_reason, 'owner') where id = $1", [ctx.ws]);
      await tx.query("update sequence_steps set status = 'blocked', blocked_reason = $2 where workspace_id = $1 and status = 'scheduled'", [ctx.ws, PAUSE_REASON]);
      return { pausedAtMs: i.nowMs };
    },
  });
}

/** Resume: clears the pause and re-plans held steps. A health pause needs the checklist first. */
export async function resumeWorkspace(db: Db, ctx: ActionContext, i: PauseInput): Promise<ActionResult<{ resumed: boolean }>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "You don't have permission to do that." };
  const w = await db.query<{ reason: string | null }>("select paused_reason as reason from workspaces where id = $1", [ctx.ws]);
  if (w.rows[0]?.reason === "health") return { ok: false, code: "invalid", message: CONTROL_MESSAGES.healthResume };
  const r = await runAction(db, ctx, {
    name: "send.resume",
    idempotencyId: i.idempotencyId,
    subject: ctx.ws,
    run: async (tx) => {
      await tx.query("update workspaces set paused_at = null, paused_reason = null where id = $1 and paused_reason is distinct from 'health'", [ctx.ws]);
      await tx.query("update sequence_steps set status = 'approved', blocked_reason = null, scheduled_for = null where workspace_id = $1 and status = 'blocked' and blocked_reason = $2", [ctx.ws, PAUSE_REASON]);
      return { resumed: true };
    },
  });
  if (r.ok) await scheduleApproved(db, { ws: ctx.ws, nowMs: i.nowMs });
  return r;
}

export async function pauseMailboxSending(db: Db, ctx: ActionContext, i: PauseInput & { mailboxId: string }): Promise<ActionResult<{ mailboxId: string }>> {
  return runAction(db, ctx, {
    name: "send.pause",
    idempotencyId: i.idempotencyId,
    subject: i.mailboxId,
    run: async (tx) => {
      await tx.query("update mailboxes set paused_reason = coalesce(paused_reason, 'owner') where id = $1 and workspace_id = $2", [i.mailboxId, ctx.ws]);
      return { mailboxId: i.mailboxId };
    },
  });
}

export async function resumeMailbox(db: Db, ctx: ActionContext, i: PauseInput & { mailboxId: string }): Promise<ActionResult<{ mailboxId: string }>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "You don't have permission to do that." };
  const m = await db.query<{ reason: string | null }>("select paused_reason as reason from mailboxes where id = $1 and workspace_id = $2", [i.mailboxId, ctx.ws]);
  if (m.rows[0]?.reason === "health") return { ok: false, code: "invalid", message: CONTROL_MESSAGES.healthResume };
  if (m.rows[0]?.reason && m.rows[0].reason !== "owner" && m.rows[0].reason !== "kill") {
    return { ok: false, code: "invalid", message: "Reconnect this mailbox in Settings to resume it." };
  }
  const r = await runAction(db, ctx, {
    name: "send.resume",
    idempotencyId: i.idempotencyId,
    subject: i.mailboxId,
    run: async (tx) => {
      await tx.query("update mailboxes set paused_reason = null where id = $1 and workspace_id = $2 and paused_reason in ('owner','kill')", [i.mailboxId, ctx.ws]);
      await tx.query("update sequence_steps set status = 'approved', blocked_reason = null, scheduled_for = null where workspace_id = $1 and status = 'blocked' and blocked_reason = $2", [ctx.ws, PAUSE_REASON]);
      return { mailboxId: i.mailboxId };
    },
  });
  if (r.ok) await scheduleApproved(db, { ws: ctx.ws, nowMs: i.nowMs });
  return r;
}

const OUT_STATUSES = ["preflight", "sending", "sent", "send_unknown", "pasted", "marked_sent", "failed_not_sent"];

/** Undo until the first send: approval undone (BP-09 guard), steps back to ready (F-S4-03, CC-31). */
/**
 * SEND.undo is the Owner's Undo button. BP-09's undo needs the Owner's own gesture and Google
 * session (GC-A1); a caller that passes only the workspace context gets the founder signed in on
 * this device (settings_local founder_email, as the send gate reads it), and none means refused.
 */
async function approvalCtxFor(db: Db, ctx: ActionContext & Partial<Pick<ApprovalCtx, "actorKind" | "gesture" | "session">>): Promise<ApprovalCtx> {
  if (ctx.actorKind && ctx.session !== undefined) return { ...ctx, actorKind: ctx.actorKind, gesture: ctx.gesture ?? null, session: ctx.session };
  const r = await db.query<{ a: string | null }>(
    "select lower(value #>> '{}') as a from settings_local where name = $1 and jsonb_typeof(value) = 'string'",
    [FOUNDER_ADDRESS_SETTING],
  );
  const email = r.rows[0]?.a ?? null;
  return { ...ctx, actorKind: "user", gesture: "click", session: email ? { signedIn: true, email } : null };
}

export async function undoSend(db: Db, ctx: ActionContext & Partial<Pick<ApprovalCtx, "actorKind" | "gesture" | "session">>, i: { sequenceId: string; idempotencyId: string; nowMs?: number }): Promise<ActionResult<{ steps: number }>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "You don't have permission to do that." };
  const out = await db.query<{ n: number }>(
    "select count(*)::int as n from sequence_steps where sequence_id = $1 and workspace_id = $2 and status = any($3::text[])",
    [i.sequenceId, ctx.ws, OUT_STATUSES],
  );
  if (Number(out.rows[0]?.n ?? 0) > 0) return { ok: false, code: "invalid", message: CONTROL_MESSAGES.alreadySent };
  try {
    const u = await undoApproval(db, await approvalCtxFor(db, ctx), { sequenceId: i.sequenceId, nowMs: i.nowMs });
    if (!u.ok) return { ok: false, code: "invalid", message: u.message };
  } catch (e) {
    if (e instanceof NotBuiltError) return { ok: false, code: "invalid", message: CONTROL_MESSAGES.notBuilt };
    throw e;
  }
  return runAction(db, ctx, {
    name: "send.undo",
    idempotencyId: i.idempotencyId,
    subject: i.sequenceId,
    run: async (tx) => {
      const r = await tx.query<{ id: string }>(
        `update sequence_steps set status = 'ready', scheduled_for = null, blocked_reason = null
          where sequence_id = $1 and workspace_id = $2 and status in ('approved','scheduled','blocked') returning id`,
        [i.sequenceId, ctx.ws],
      );
      return { steps: r.rows.length };
    },
  });
}

async function pauseState(db: Db, ws: string): Promise<"owner" | "health" | "kill" | null> {
  const r = await db.query<{ at: unknown; reason: string | null }>("select paused_at as at, paused_reason as reason from workspaces where id = $1", [ws]);
  const row = r.rows[0];
  if (!row || toMs(row.at) === null) return null;
  return (row.reason as "owner" | "health" | "kill" | null) ?? "owner";
}

function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Start of the local day of `nowMs` in `zone`. */
function dayStart(nowMs: number, zone: string): number {
  const l = localParts(nowMs, zone);
  return zonedTime(zone, l.y, l.mo, l.d, 0, 0);
}

async function todayCounts(db: Db, ws: string, nowMs: number, zone: string, mailboxId?: string | null): Promise<{ count: number; cap: number }> {
  const since = dayStart(nowMs, zone);
  const c = await db.query<{ n: number }>(
    `select count(*)::int as n from sends where workspace_id = $1 and ($3::uuid is null or mailbox_id = $3)
      and kind in ('first_touch','follow_up','manual_marked') and status in ('queued','sending','sent','send_unknown')
      and coalesce(attempted_at, created_at) >= to_timestamp($2::double precision / 1000)`,
    [ws, since, mailboxId ?? null],
  );
  const cap = await db.query<{ n: number }>(
    "select coalesce(sum(daily_cap), 0)::int as n from mailboxes where workspace_id = $1 and ($2::uuid is null or id = $2)",
    [ws, mailboxId ?? null],
  );
  return { count: Number(c.rows[0].n), cap: Number(cap.rows[0].n) };
}

export interface StripState {
  state: "sending" | "paused" | "stopped" | "idle";
  text: string;
}

/** The status strip: "6 of 15 sends today · Next send 10:40", Paused, or stopped by the operator. */
export async function statusStrip(db: Db, i: { ws: string; nowMs: number; operator: OperatorCheck | null; zone?: string }): Promise<StripState> {
  if (!i.operator || !i.operator.ok) return { state: "stopped", text: CONTROL_MESSAGES.stopped };
  const p = await pauseState(db, i.ws);
  if (p) return { state: "paused", text: p === "kill" ? CONTROL_MESSAGES.killed : CONTROL_MESSAGES.paused };
  const asked = pendingPauseRequest(db, i.ws, i.nowMs);
  if (asked) return { state: "paused", text: PAUSE_FILE_MESSAGES.sent(asked.holderName) };
  const next = await db.query<{ at: unknown }>(
    "select min(scheduled_for) as at from sequence_steps where workspace_id = $1 and status = 'scheduled' and channel = 'email'",
    [i.ws],
  );
  const at = toMs(next.rows[0]?.at);
  if (at === null) return { state: "idle", text: CONTROL_MESSAGES.idle };
  const zone = i.zone ?? browserZone();
  const t = await todayCounts(db, i.ws, i.nowMs, zone);
  const l = localParts(at, zone);
  return { state: "sending", text: `${t.count} of ${t.cap} sends today · Next send ${l.h}:${String(l.mi).padStart(2, "0")}` };
}

export interface NextSend {
  stepId: string;
  atMs: number;
  person: string;
  email: string | null;
  mailbox: string;
  zone: string | null;
  when: string;
}

/** "What sends next": scheduled sends with time, person and mailbox; held steps with reasons. */
export async function whatSendsNext(db: Db, i: { ws: string; nowMs: number; limit?: number }): Promise<{ next: NextSend[]; blocked: Array<{ stepId: string; reason: string; person: string }> }> {
  const rows = await db.query<{ id: string; status: string; at: unknown; reason: string | null; name: string | null; email: string | null; pz: string | null; hz: string | null; mailbox: string | null }>(
    `select s.id, s.status, s.scheduled_for as at, s.blocked_reason as reason, p.name, p.email,
            p.time_zone as pz, a.hq_time_zone as hz,
            (select m.address from mailboxes m where m.workspace_id = s.workspace_id order by m.created_at, m.id limit 1) as mailbox
       from sequence_steps s join sequences q on q.id = s.sequence_id join accounts a on a.id = q.account_id
       left join people p on p.id = s.person_id
      where s.workspace_id = $1 and s.channel = 'email' and s.status in ('scheduled','blocked','send_unknown')
      order by s.scheduled_for nulls last, s.step_no`,
    [i.ws],
  );
  const next: NextSend[] = [];
  const blocked: Array<{ stepId: string; reason: string; person: string }> = [];
  for (const r of rows.rows) {
    const person = r.name ?? r.email ?? "Unknown person";
    if (r.status === "scheduled") {
      const atMs = toMs(r.at);
      if (atMs === null) continue;
      const z = recipientZone({ personZone: r.pz, hqZone: r.hz });
      next.push({ stepId: r.id, atMs, person, email: r.email, mailbox: r.mailbox ?? "", zone: z.zone, when: z.zone ? formatSendTime(atMs, z.zone) : "" });
    } else {
      blocked.push({ stepId: r.id, reason: (r.reason ?? "").trim() || (r.status === "send_unknown" ? HOLD_REASONS.sendUnknown : "Waiting for you"), person });
    }
  }
  next.sort((a, b) => a.atMs - b.atMs);
  return { next: next.slice(0, i.limit ?? 50), blocked };
}

export interface SendConfirmation {
  recipient: string;
  firstSendAtMs: number;
  zone: string;
  mailbox: string;
  todayCount: number;
  cap: number;
  text: string;
}

/** Shown right after approval (F-S4-03): who, first send time in their hours, mailbox, today x of cap. */
export async function sendConfirmation(db: Db, i: { sequenceId: string; nowMs: number }): Promise<SendConfirmation> {
  const r = await db.query<{ ws: string; email: string; name: string | null; at: unknown; pz: string | null; hz: string | null; mailbox: string | null; mailbox_id: string | null }>(
    `select s.workspace_id as ws, p.email, p.name, s.scheduled_for as at, p.time_zone as pz, a.hq_time_zone as hz,
            m.address as mailbox, m.id as mailbox_id
       from sequence_steps s join sequences q on q.id = s.sequence_id join accounts a on a.id = q.account_id
       left join people p on p.id = s.person_id
       left join lateral (select x.id, x.address from mailboxes x where x.workspace_id = s.workspace_id order by x.created_at, x.id limit 1) m on true
      where s.sequence_id = $1 and s.channel = 'email'
      order by s.step_no limit 1`,
    [i.sequenceId],
  );
  const row = r.rows[0];
  if (!row) throw new Error("sendConfirmation: no email step");
  const z = recipientZone({ personZone: row.pz, hqZone: row.hz });
  const zone = z.zone ?? "UTC";
  const at = toMs(row.at) ?? i.nowMs;
  const t = await todayCounts(db, row.ws, i.nowMs, zone, row.mailbox_id);
  const paused = await pauseState(db, row.ws);
  const parts = [
    `To ${row.name ? `${row.name} <${row.email}>` : row.email}`,
    z.zone ? `first email ${formatSendTime(at, zone)}` : "first email waits for their time zone",
    `from ${row.mailbox ?? "your mailbox"}`,
    `today ${t.count} of ${t.cap}`,
  ];
  const text = `${parts.join(" · ")}${paused ? " · Sending paused — nothing goes out until you resume" : " · Undo until the first email goes out"}`;
  return { recipient: row.email, firstSendAtMs: at, zone, mailbox: row.mailbox ?? "", todayCount: t.count, cap: t.cap, text };
}
