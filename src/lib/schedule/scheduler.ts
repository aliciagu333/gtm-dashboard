/**
 * The send scheduler (BP-12b; GC-B5, GC-C1, GC-I2, JOB-13, JOB-14, JOB-44, F-S2-13, D460, D461).
 * Runs in the leader tab while the app is open; nothing runs while it is closed, so a sleeping
 * laptop never sends late: on reopen every overdue step is re-checked and moved into the
 * recipient's next window. Approved steps get a time inside the recipient's working hours
 * (planSchedule); each tick hands at most ONE due step to BP-12a's sendStep, which runs canSend
 * and BP-03e's outbox (one Gmail call per outbox row, never retried). The tick maps the outcome
 * to the step: sent, "Failed — not sent" with the reason (never retried), send_unknown (never
 * retried; the account's later steps wait as blocked until the Owner decides), cancelled on a
 * reply or opt-out (with every unsent step of the account, GC-C1), or blocked with a reason.
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import { provider } from "@/lib/contracts/providers";
import { createSuppressionChecker } from "@/lib/suppression/check";
import type { DriveTransport } from "@/lib/backup/drive";
import { CANCELLABLE_STEP_STATUS } from "@/lib/contracts/enums";
import { inWindow, nextWindowStart, recipientZone, weekendFor } from "./window";
import { planSchedule, MIN_GAP_MS, type PlanItem } from "./plan";
import { sendStep, type StepSendResult, type DispatchDeps } from "@/lib/send/upstream";
import { applyPauseFile } from "@/lib/send/pause-file";

export { planSchedule, MIN_GAP_MS, seededRandom, JITTER_MS } from "./plan";

const DAY = 24 * 60 * 60_000;
/** An approved step older than this is stale: it is held for the Owner, never sent (JOB-44). */
export const STALE_APPROVAL_MS = 14 * DAY;

export const HOLD_REASONS = {
  noZone: (name: string) => `Waiting for ${name}'s time zone — add it on the account page`,
  firstTouch: "Already had a first email from you — no second first email",
  paused: "Sending paused",
  regionUnknown: "Region unknown — check the person's country before sending",
  stale: "Approved more than 2 weeks ago — approve it again to send",
  sendUnknown: "An earlier email may or may not have gone out — decide on the card first",
  edited: "Edited after approval — needs your approval again",
  reply: "They replied — automated steps stopped",
  suppressed: "Opted out — never contacted again",
} as const;

const ts = (p: string) => `to_timestamp(${p}::double precision / 1000)`;
const toMs = (v: unknown): number | null => (v === null || v === undefined ? null : typeof v === "string" ? Date.parse(v) : (v as Date).getTime());

interface Candidate {
  step_id: string;
  sequence_id: string;
  account_id: string;
  person_id: string | null;
  step_no: number;
  day_offset: number;
  channel: string;
  status: string;
  person_name: string | null;
  person_email: string | null;
  person_zone: string | null;
  hq_zone: string | null;
  country: string | null;
  mailbox_id: string | null;
  daily_cap: number | null;
}

const CANDIDATE_SQL = `
  select s.id as step_id, s.sequence_id, q.account_id, s.person_id, s.step_no, s.day_offset, s.channel, s.status,
         p.name as person_name, p.email as person_email, p.time_zone as person_zone, a.hq_time_zone as hq_zone,
         null::text as country,
         coalesce(q.mailbox_id, (select m.id from mailboxes m where m.workspace_id = s.workspace_id order by m.created_at, m.id limit 1)) as mailbox_id,
         (select m.daily_cap from mailboxes m where m.id = coalesce(q.mailbox_id,
            (select m2.id from mailboxes m2 where m2.workspace_id = s.workspace_id order by m2.created_at, m2.id limit 1))) as daily_cap
    from sequence_steps s
    join sequences q on q.id = s.sequence_id
    join accounts a on a.id = q.account_id
    left join people p on p.id = s.person_id
   where s.workspace_id = $1`;

/** Every scheduler write goes through the shared write path (BR-3, D463): one transaction each. */
async function sysWrite<R>(db: Db | PgClient, fn: (tx: PgClient) => Promise<R>): Promise<R> {
  if ("writeOnce" in db) {
    const a = new Uint8Array(8);
    globalThis.crypto.getRandomValues(a);
    const r = await db.writeOnce(`sched:${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`, fn);
    return r.result as R;
  }
  return fn(db); // already inside a write transaction
}

async function setStep(db: Db | PgClient, stepId: string, status: string, o: { reason?: string | null; cancelReason?: string | null; atMs?: number | null; from?: readonly string[] } = {}): Promise<boolean> {
  const from = o.from ?? null;
  const r = await sysWrite(db, (tx) => tx.query<{ id: string }>(
    `update sequence_steps set status = $2,
            blocked_reason = case when $2 in ('blocked','failed_not_sent','send_unknown') then $3 else null end,
            cancel_reason = case when $2 = 'cancelled' then coalesce($4, cancel_reason) else cancel_reason end,
            scheduled_for = case when $5::double precision is null then scheduled_for else ${ts("$5")} end
      where id = $1 and ($6::text[] is null or status = any($6::text[])) returning id`,
    [stepId, status, o.reason ?? null, o.cancelReason ?? null, o.atMs ?? null, from],
  ));
  return r.rows.length > 0;
}

/** Steps of an account that a stop cancels: never one already sent (GC-C1, GC-D3). */
async function cancelAccount(db: Db, accountId: string, reason: string): Promise<number> {
  const r = await sysWrite(db, (tx) => tx.query<{ id: string }>(
    `update sequence_steps s set status = 'cancelled', cancel_reason = $2, blocked_reason = null
       from sequences q where q.id = s.sequence_id and q.account_id = $1 and s.status = any($3::text[]) returning s.id`,
    [accountId, reason, CANCELLABLE_STEP_STATUS],
  ));
  return r.rows.length;
}

/** First touch already out to this person (any mailbox, any sequence)? (F-S2-13) */
async function hadFirstTouch(db: Db, personId: string, exceptSequence: string): Promise<boolean> {
  const r = await db.query<{ n: number }>(
    `select count(*)::int as n from sends x
      where x.person_id = $1 and x.kind = 'first_touch' and x.status in ('queued','sending','sent','send_unknown')
        and (x.step_id is null or x.step_id not in (select id from sequence_steps where sequence_id = $2))`,
    [personId, exceptSequence],
  );
  return Number(r.rows[0].n) > 0;
}

// The same database check the send gate uses (BP-05a, D463); no email means treat as suppressed.
async function isSuppressed(db: Db, ws: string, email: string | null): Promise<boolean> {
  if (!email) return true;
  return createSuppressionChecker(db).isSuppressed(ws, { email });
}

async function takenTimes(db: Db, mailboxId: string | null): Promise<number[]> {
  if (!mailboxId) return [];
  const r = await db.query<{ t: unknown }>(
    `select s.scheduled_for as t from sequence_steps s join sequences q on q.id = s.sequence_id
      where s.status = 'scheduled' and s.channel = 'email' and s.scheduled_for is not null
        and coalesce(q.mailbox_id, (select m.id from mailboxes m where m.workspace_id = s.workspace_id order by m.created_at, m.id limit 1)) = $1`,
    [mailboxId],
  );
  return r.rows.map((x) => toMs(x.t)).filter((x): x is number => x !== null);
}

export interface ScheduleResult {
  scheduled: string[];
  waiting: Array<{ stepId: string; reason: string }>;
}

/**
 * Give every approved email step a send time in its recipient's window (step k at least its
 * day offset after now). Waits with a reason when the zone is unknown (never guessed) or the
 * person already had a first touch. Safe to run again and from several tabs at once.
 */
export async function scheduleApproved(db: Db, o: { ws: string; nowMs: number; seed?: number }): Promise<ScheduleResult> {
  const rows = (await db.query<Candidate>(`${CANDIDATE_SQL} and (s.status = 'approved' or (s.status = 'blocked' and s.blocked_reason like 'Waiting for %time zone%')) and s.channel = 'email' order by s.sequence_id, s.step_no`, [o.ws])).rows;
  const out: ScheduleResult = { scheduled: [], waiting: [] };
  const byMailbox = new Map<string, Array<PlanItem & { row: Candidate }>>();
  for (const row of rows) {
    const z = recipientZone({ personZone: row.person_zone, hqZone: row.hq_zone });
    if (z.zone === null) {
      const reason = HOLD_REASONS.noZone(row.person_name ?? "this person");
      await setStep(db, row.step_id, "blocked", { reason, from: ["approved", "blocked"] });
      out.waiting.push({ stepId: row.step_id, reason });
      continue;
    }
    if (row.step_no === 1 && row.person_id && (await hadFirstTouch(db, row.person_id, row.sequence_id))) {
      await setStep(db, row.step_id, "blocked", { reason: HOLD_REASONS.firstTouch, from: ["approved"] });
      out.waiting.push({ stepId: row.step_id, reason: HOLD_REASONS.firstTouch });
      continue;
    }
    const key = row.mailbox_id ?? "none";
    const list = byMailbox.get(key) ?? [];
    list.push({ id: row.step_id, zone: z.zone, weekend: weekendFor(row.country), earliestMs: o.nowMs + row.day_offset * DAY, row });
    byMailbox.set(key, list);
  }
  for (const [mailboxId, items] of byMailbox) {
    const cap = Number(items[0].row.daily_cap ?? 10);
    const plan = planSchedule({ items, nowMs: o.nowMs, cap, minGapMs: MIN_GAP_MS, seed: o.seed ?? (o.nowMs & 0x7fffffff), taken: await takenTimes(db, mailboxId === "none" ? null : mailboxId) });
    for (const p of plan) {
      if (await setStep(db, p.id, "scheduled", { atMs: p.atMs, from: ["approved", "blocked"] })) out.scheduled.push(p.id);
    }
  }
  return out;
}

/**
 * On app open (JOB-44, JOB-14): every overdue scheduled step is re-checked — replies, opt-outs,
 * region, staleness — and moved into the recipient's next working window, never sent late.
 */
export async function reopenCatchUp(db: Db, o: { ws: string; nowMs: number }): Promise<{ rescheduled: string[] }> {
  const rows = (await db.query<Candidate & { scheduled_for: unknown; region: string | null; approved_at: unknown; replied: boolean }>(
    `${CANDIDATE_SQL.replace("null::text as country,", `null::text as country, s.scheduled_for, p.region,
        (select max(ap.created_at) from approvals ap where ap.subject_type = 'sequence' and ap.subject_id = q.id and ap.undone_at is null) as approved_at,
        exists (select 1 from replies r where r.account_id = q.account_id) as replied,`)}
       and s.status = 'scheduled' and s.scheduled_for < ${ts("$2")} order by s.scheduled_for`,
    [o.ws, o.nowMs],
  )).rows;
  const rescheduled: string[] = [];
  const items: Array<PlanItem & { mailbox: string | null; cap: number }> = [];
  for (const row of rows) {
    if (row.replied) {
      await cancelAccount(db, row.account_id, "reply");
      continue;
    }
    if (await isSuppressed(db, o.ws, row.person_email)) {
      await setStep(db, row.step_id, "cancelled", { cancelReason: "suppressed", from: ["scheduled"] });
      continue;
    }
    if (!row.region || row.region === "unknown") {
      await setStep(db, row.step_id, "blocked", { reason: HOLD_REASONS.regionUnknown, from: ["scheduled"] });
      continue;
    }
    const approvedAt = toMs(row.approved_at);
    if (approvedAt !== null && o.nowMs - approvedAt > STALE_APPROVAL_MS) {
      await setStep(db, row.step_id, "blocked", { reason: HOLD_REASONS.stale, from: ["scheduled"] });
      continue;
    }
    const z = recipientZone({ personZone: row.person_zone, hqZone: row.hq_zone });
    if (z.zone === null) {
      await setStep(db, row.step_id, "blocked", { reason: HOLD_REASONS.noZone(row.person_name ?? "this person"), from: ["scheduled"] });
      continue;
    }
    items.push({ id: row.step_id, zone: z.zone, weekend: weekendFor(row.country), earliestMs: o.nowMs, mailbox: row.mailbox_id, cap: Number(row.daily_cap ?? 10) });
  }
  const groups = new Map<string, typeof items>();
  for (const it of items) groups.set(it.mailbox ?? "none", [...(groups.get(it.mailbox ?? "none") ?? []), it]);
  for (const [mb, list] of groups) {
    const taken = (await takenTimes(db, mb === "none" ? null : mb)).filter((t) => t >= o.nowMs);
    const plan = planSchedule({ items: list, nowMs: o.nowMs, cap: list[0].cap, minGapMs: MIN_GAP_MS, seed: o.nowMs & 0x7fffffff, taken });
    for (const p of plan) if (await setStep(db, p.id, "scheduled", { atMs: p.atMs, from: ["scheduled"] })) rescheduled.push(p.id);
  }
  return { rescheduled };
}

export interface TickResult {
  sent: number;
  held: number;
  cancelled: number;
}

/** What the tick needs from the running app: BP-12a's sendStep deps plus the Drive pause file. */
/** The send gate's and worker's inputs from the running app (BP-12a), plus the Drive pause file. */
export type TickDeps = DispatchDeps & { drive?: DriveTransport };

/** Later unsent steps of accounts with an unclear send wait as blocked (D460). */
async function blockAfterUnknown(db: Db, ws: string): Promise<void> {
  await sysWrite(db, (tx) => tx.query(
    `update sequence_steps s set status = 'blocked', blocked_reason = $2
       from sequences q
      where q.id = s.sequence_id and s.workspace_id = $1 and s.status in ('approved','scheduled')
        and exists (select 1 from sequence_steps u join sequences uq on uq.id = u.sequence_id
                     where uq.account_id = q.account_id and u.status = 'send_unknown')`,
    [ws, HOLD_REASONS.sendUnknown],
  ));
}

/** Pause is read from the primary database at every tick (DB-47): due steps are held. */
async function holdPaused(db: Db, ws: string, nowMs: number): Promise<number> {
  const r = await sysWrite(db, (tx) => tx.query<{ id: string }>(
    `update sequence_steps s set status = 'blocked', blocked_reason = $3
       from sequences q
      where q.id = s.sequence_id and s.workspace_id = $1 and s.status = 'scheduled' and s.scheduled_for <= ${ts("$2")}
        and ((select w.paused_at from workspaces w where w.id = $1) is not null
             or exists (select 1 from mailboxes m where m.id = coalesce(q.mailbox_id,
                  (select m2.id from mailboxes m2 where m2.workspace_id = s.workspace_id order by m2.created_at, m2.id limit 1))
                  and m.paused_reason is not null))
      returning s.id`,
    [ws, nowMs, HOLD_REASONS.paused],
  ));
  return r.rows.length;
}

async function workspaceOf(db: Db): Promise<string | null> {
  const r = await db.query<{ id: string }>("select id from workspaces order by created_at, id limit 1");
  return r.rows[0]?.id ?? null;
}

/** Map one sendStep outcome to the step (never retried after a failure or an unclear send). */
async function applyOutcome(db: Db, row: Candidate, out: StepSendResult, nowMs: number, t: TickResult): Promise<void> {
  switch (out.result) {
    case "sent":
    case "already_sent":
      await sysWrite(db, (tx) => tx.query(
        `update sequence_steps set status = 'sent', blocked_reason = null, sent_at = coalesce(sent_at, ${ts("$2")}),
                provider_message_id = coalesce(provider_message_id, (select x.provider_message_id from sends x where x.step_id = $1 and x.status = 'sent' limit 1))
          where id = $1 and status in ('scheduled','preflight','sending')`,
        [row.step_id, nowMs],
      ));
      t.sent += 1;
      return;
    case "failed_not_sent":
    case "refused":
      await setStep(db, row.step_id, "failed_not_sent", { reason: out.message });
      t.held += 1;
      return;
    case "send_unknown":
      await setStep(db, row.step_id, "send_unknown", { reason: HOLD_REASONS.sendUnknown });
      await blockAfterUnknown(db, (await workspaceOf(db)) ?? "");
      t.held += 1;
      return;
    case "cancelled":
      t.cancelled += await cancelAccount(db, row.account_id, out.reason || "reply");
      return;
    case "waiting":
    case "blocked":
      // No send session, the reply check could not run, or Gmail asked us to slow down: the
      // step stays scheduled and is tried at a later tick (nothing was handed to Gmail).
      t.held += 1;
      return;
    case "held":
      t.held += 1;
      switch (out.check) {
        case "account_stopped":
        case "reply_check_open":
          t.cancelled += await cancelAccount(db, row.account_id, "reply");
          return;
        case "suppression":
          await setStep(db, row.step_id, "cancelled", { cancelReason: "suppressed" });
          t.cancelled += 1;
          return;
        case "approval":
          await setStep(db, row.step_id, "blocked", { reason: HOLD_REASONS.edited });
          return;
        case "send_window":
        case "cap": {
          const z = recipientZone({ personZone: row.person_zone, hqZone: row.hq_zone });
          if (z.zone) {
            const from = out.check === "cap" ? nowMs + 12 * 60 * 60_000 : nowMs + 60_000;
            await setStep(db, row.step_id, "scheduled", { atMs: nextWindowStart(from, z.zone, weekendFor(row.country)) });
          }
          return;
        }
        case "pauses":
        case "kill_switch":
          await setStep(db, row.step_id, "blocked", { reason: out.reason || HOLD_REASONS.paused });
          return;
        case "operator":
        case "sending_device":
        case "restore_hold":
        case "reply_capture":
          return; // waits: nothing is changed, the next tick tries again
        default:
          await setStep(db, row.step_id, "blocked", { reason: out.reason });
          return;
      }
    default:
      t.held += 1;
  }
}

/**
 * One tick of the leader tab (every few seconds while the app is open): read the Drive pause
 * file (30 s poll and before every send), hold due steps when paused, then hand at most one due
 * step to sendStep. A step that is due outside its recipient's window is moved, never sent.
 */
export async function runSchedulerTick(db: Db, deps: TickDeps): Promise<TickResult> {
  const t: TickResult = { sent: 0, held: 0, cancelled: 0 };
  const ws = await workspaceOf(db);
  if (!ws) return t;
  if (deps.drive) await applyPauseFile(db, { drive: deps.drive, nowMs: deps.nowMs });
  await blockAfterUnknown(db, ws);
  t.held += await holdPaused(db, ws, deps.nowMs);

  const due = (await db.query<Candidate>(
    `${CANDIDATE_SQL} and s.status = 'scheduled' and s.channel = 'email' and s.scheduled_for <= ${ts("$2")} order by s.scheduled_for, s.id`,
    [ws, deps.nowMs],
  )).rows;
  for (const row of due) {
    const z = recipientZone({ personZone: row.person_zone, hqZone: row.hq_zone });
    if (z.zone === null) {
      await setStep(db, row.step_id, "blocked", { reason: HOLD_REASONS.noZone(row.person_name ?? "this person"), from: ["scheduled"] });
      continue;
    }
    if (!inWindow(deps.nowMs, z.zone, weekendFor(row.country))) {
      await setStep(db, row.step_id, "scheduled", { atMs: nextWindowStart(deps.nowMs, z.zone, weekendFor(row.country)), from: ["scheduled"] });
      continue;
    }
    // Claim the step so a second tab's tick never hands the same step over (UI-15).
    if (!(await setStep(db, row.step_id, "preflight", { from: ["scheduled"] }))) continue;
    let out: StepSendResult;
    try {
      out = await sendStep(db, { stepId: row.step_id }, deps);
    } catch (e) {
      await setStep(db, row.step_id, "scheduled", { from: ["preflight"] });
      throw e;
    }
    if (out.result === "held" || out.result === "waiting" || out.result === "blocked") {
      await setStep(db, row.step_id, "scheduled", { from: ["preflight"] });
    }
    await applyOutcome(db, row, out, deps.nowMs, t);
    break; // one at a time (AI-17, JOB-13)
  }
  return t;
}

/** A queued send job's payload: only `{ stepId }` is accepted; anything else is refused (JOB-06). */
export async function runSendJob(db: Db, payload: unknown, deps: TickDeps): Promise<StepSendResult | { result: "refused_payload"; reason: string }> {
  const keys = payload && typeof payload === "object" && !Array.isArray(payload) ? Object.keys(payload) : [];
  const stepId = keys.length === 1 && keys[0] === "stepId" ? (payload as { stepId: unknown }).stepId : null;
  if (typeof stepId !== "string" || !/^[0-9a-f-]{36}$/i.test(stepId)) return { result: "refused_payload", reason: "Unknown job shape" };
  const r = await db.query<{ status: string; due: boolean }>(`select status, scheduled_for <= ${ts("$2")} as due from sequence_steps where id = $1`, [stepId, deps.nowMs]);
  if (!r.rows.length || r.rows[0].status !== "scheduled" || !r.rows[0].due) return { result: "refused_payload", reason: "This step isn't due" };
  const ws = (await workspaceOf(db)) ?? "";
  const row = (await db.query<Candidate>(`${CANDIDATE_SQL} and s.id = $2`, [ws, stepId])).rows[0];
  if (!row) return { result: "refused_payload", reason: "This step isn't due" };
  if (!(await setStep(db, stepId, "preflight", { from: ["scheduled"] }))) return { result: "refused_payload", reason: "Already being sent" };
  const out = await sendStep(db, { stepId }, deps);
  if (out.result === "held" || out.result === "waiting" || out.result === "blocked") await setStep(db, stepId, "scheduled", { from: ["preflight"] });
  await applyOutcome(db, row, out, deps.nowMs, { sent: 0, held: 0, cancelled: 0 });
  return out;
}
