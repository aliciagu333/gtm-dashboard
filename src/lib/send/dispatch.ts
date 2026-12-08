/**
 * Sending one approved step (BP-12a): the one gate, then a daily slot, then the BP-03e outbox.
 *
 *  1. canSend runs every rule in GUARDRAILS order (src/lib/send/gate.ts). A failed or UNKNOWN
 *     check holds the step with that check's plain reason: no sends row, no slot (BR-10, CC-20).
 *  2. reserveSlot takes one slot on the mailbox and its domain, atomically (DB-30). No room:
 *     held at "cap", and the step's blocked reason says "daily limit" (carry-over, F-S4-04).
 *  3. The outbox row is created once per step (deterministic send key: approval content hash
 *     + step number, JOB-04), carries step_id, person_id and account_id, and owns the slot
 *     (sends.reserved_at). A pass whose slot is not needed (another pass already queued the
 *     row, or it is already sent) gives its slot back at once.
 *  4. processSend makes the one Gmail call (BP-03e: recipient guard outside production, send
 *     session, fresh reply check, Sent search). Right before the claim the gate runs again, so a
 *     pause, kill, reply or opt-out that landed meanwhile still stops it (JOB-09, EM-39).
 *     One mailbox sends one email at a time in this tab (EM-05).
 *  5. Anything that was definitely not sent gives the slot back (held, refused, cancelled,
 *     returned to the queue). Sent and send_unknown keep it: Gmail may have taken it (GC-B6).
 *  6. Gmail's quotas never become a retry loop: a 429 with a retry time pauses the mailbox until
 *     then (EM-03); a 403 dailyLimitExceeded pauses all sending and records a health event (EM-17).
 *
 * The step's own status is the scheduler's (BP-12b); this module never changes it. Real
 * prospect email only on the production site: the outbox's recipient guard (BR-6, JOB-11).
 * No key here is random (JOB-04): write keys are derived from the step, the row and the time.
 */
import type { Db } from "@/lib/db/open";
import type { PgClient } from "@/lib/db/client";
import type { ActionContext, ActionResult } from "@/lib/db/action";
import { readLegalIdentity } from "@/lib/legal/identity";
import { composeManualEmail } from "@/lib/manual/actions";
import type { Region } from "@/lib/compliance/region";
import { canSend, GATE_REASONS, type GateCheck } from "./gate";
import { reserveSlot, releaseSlotTx, capDay } from "./caps";
import { currentSequenceHash as storedSequenceHash } from "./content-hash";
import { buildStepMessage } from "./message";
import { queueSend, processSend, decideUnknown, getSend, type SendOutcome, type SendStatus, type WorkerDeps, type RateLimitInfo } from "./outbox";

/** What sendStep and decideUnknownSend take from the running app: the gate's inputs plus the worker's. */
export type DispatchDeps = Parameters<typeof canSend>[2] & Omit<WorkerDeps, "beforeSend" | "onRateLimit">;

export type Held = { result: "held"; check: GateCheck; reason: string };
export type StepSendOutcome = SendOutcome | Held;

/** A quota pause with no retry time from Gmail lasts at least this long (EM-03). */
export const QUOTA_PAUSE_MIN_MS = 15 * 60_000;
const quotaUntilSetting = (mailboxId: string) => `send_quota_paused_until:${mailboxId}`;

/** A write key unique to this pass (getRandomValues; never a send key, JOB-04). */
function passKey(prefix: string): string {
  const a = new Uint8Array(8);
  globalThis.crypto.getRandomValues(a);
  return `${prefix}:${Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

const ts = (p: string) => `to_timestamp(${p}::double precision / 1000)`;

interface StepRow {
  id: string;
  workspace_id: string;
  sequence_id: string;
  step_no: number;
  channel: string;
  person_id: string | null;
  account_id: string;
  email: string | null;
  region: Region | null;
  subject: string | null;
  body: string | null;
  approved_hash: string | null;
  mailbox_id: string | null;
  earlier_sent: boolean;
}

async function loadStep(db: Pick<PgClient, "query">, stepId: string): Promise<StepRow | null> {
  const r = await db.query<StepRow>(
    `select st.id, st.workspace_id, st.sequence_id, st.step_no, st.channel, st.person_id, s.account_id,
            p.email, p.region, mb.subject, mb.body, s.content_hash as approved_hash,
            coalesce(s.mailbox_id, (select m.id from mailboxes m where m.workspace_id = st.workspace_id order by m.created_at, m.id limit 1)) as mailbox_id,
            exists(select 1 from sequence_steps e where e.sequence_id = st.sequence_id and e.step_no < st.step_no
                     and e.channel = 'email' and (e.sent_at is not null or e.status in ('sent','marked_sent'))) as earlier_sent
       from sequence_steps st
       join sequences s on s.id = st.sequence_id
       left join people p on p.id = st.person_id
       left join lateral (select subject, body from message_bodies m where m.step_id = st.id
                          order by m.version desc, m.created_at desc, m.id desc limit 1) mb on true
      where st.id = $1`,
    [stepId],
  );
  return r.rows[0] ?? null;
}

/** approval content hash + step number: the same on every pass, never random (JOB-04, JOB-05). */
async function sendKeyOf(db: Db, step: StepRow): Promise<string> {
  const hash = step.approved_hash ?? (await storedSequenceHash(db, step.sequence_id)) ?? "none";
  return `step:${step.id}:${hash.slice(0, 32)}:${step.step_no}`;
}

async function writeBlockedReason(db: Db, stepId: string, reason: string | null): Promise<void> {
  await db.writeOnce(passKey("send.blocked"), async (tx) => {
    await tx.query("update sequence_steps set blocked_reason = $2 where id = $1", [stepId, reason]);
  });
}

// ---- One email at a time per mailbox in this tab (EM-05) ----

const mailboxLocks = new WeakMap<object, Map<string, Promise<unknown>>>();

async function oneAtATime<T>(db: Db, mailboxId: string, fn: () => Promise<T>): Promise<T> {
  let locks = mailboxLocks.get(db);
  if (!locks) {
    locks = new Map();
    mailboxLocks.set(db, locks);
  }
  const prev = locks.get(mailboxId) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => undefined);
  locks.set(mailboxId, tail);
  try {
    return await run;
  } finally {
    if (locks.get(mailboxId) === tail) locks.delete(mailboxId);
  }
}

// ---- Slots owned by outbox rows ----

/** The row takes this pass's slot if it has none; otherwise the slot goes back. */
async function attachOrRelease(db: Db, sendId: string, mailboxId: string, day: string, nowMs: number): Promise<void> {
  await db.writeOnce(passKey("send.slot.attach"), async (tx) => {
    const up = await tx.query(
      `update sends set reserved_at = ${ts("$2")} where id = $1 and reserved_at is null and status = 'queued' and sent_at is null returning id`,
      [sendId, nowMs],
    );
    if (up.rows.length === 0) await releaseSlotTx(tx, { mailboxId, day });
  });
}

/** A row that was definitely not sent gives its slot back (once). */
async function releaseRowSlot(db: Db, sendId: string): Promise<void> {
  const row = await getSend(db, sendId);
  if (!["queued", "failed_not_sent", "cancelled"].includes(row.status)) return;
  await db.writeOnce(passKey("send.slot.release"), async (tx) => {
    const r = await tx.query<{ mailbox_id: string; reserved_ms: number; zone: string | null }>(
      `select s.mailbox_id, (extract(epoch from s.reserved_at) * 1000)::float8 as reserved_ms, m.time_zone as zone
         from sends s join mailboxes m on m.id = s.mailbox_id
        where s.id = $1 and s.reserved_at is not null and s.sent_at is null
          and s.status in ('queued','failed_not_sent','cancelled')
        for update of s`,
      [sendId],
    );
    if (r.rows.length === 0) return;
    const x = r.rows[0];
    await tx.query("update sends set reserved_at = null where id = $1", [sendId]);
    await releaseSlotTx(tx, { mailboxId: x.mailbox_id, day: capDay(Number(x.reserved_ms), x.zone) });
  });
}

// ---- Gmail quota answers (EM-03, EM-17) ----

function retryAtFrom(o: RateLimitInfo, nowMs: number): number {
  const m = /retry after\s+(\d{4}-\d{2}-\d{2}T[0-9:.]+Z?)/i.exec(o.detail ?? "");
  const fromText = m ? Date.parse(m[1]) : NaN;
  const candidates = [nowMs + QUOTA_PAUSE_MIN_MS];
  if (Number.isFinite(fromText)) candidates.push(fromText);
  if (o.retryAfterMs) candidates.push(nowMs + o.retryAfterMs);
  return Math.max(...candidates);
}

async function handleQuota(db: Db, ws: string, mailboxId: string, o: RateLimitInfo | null, nowMs: number): Promise<void> {
  if (!o) return;
  if (o.status === 403 && /dailyLimitExceeded/i.test(o.detail ?? "")) {
    // EM-17: the project-wide quota stops everyone: a global pause plus a health event.
    await db.writeOnce(passKey("send.quota.workspace"), async (tx) => {
      await tx.query("update workspaces set paused_at = coalesce(paused_at, " + ts("$2") + "), paused_reason = coalesce(paused_reason, 'health') where id = $1", [ws, nowMs]);
      await tx.query(
        "insert into health_events (workspace_id, scope, scope_id, metric, value, action) values ($1, 'workspace', $2, 'gmail_daily_limit', null, 'pause')",
        [ws, ws],
      );
      await tx.query("select audit_append($1, 'system', null, 'send.quota_paused', $2, $3::jsonb)", [ws, ws, JSON.stringify({ scope: "workspace" })]);
    });
    return;
  }
  if (o.status !== 429) return; // 403 userRateLimitExceeded: rejected, safe to try on the next pass (EM-05)
  // EM-03: Gmail's sending limit for this mailbox: paused until the retry time Gmail gave.
  const until = retryAtFrom(o, nowMs);
  await db.writeOnce(passKey("send.quota.mailbox"), async (tx) => {
    await tx.query("update mailboxes set paused_reason = coalesce(paused_reason, 'health') where id = $1", [mailboxId]);
    await tx.query(
      "insert into settings_local (name, value) values ($1, $2::jsonb) on conflict (name) do update set value = excluded.value, updated_at = now()",
      [quotaUntilSetting(mailboxId), JSON.stringify(until)],
    );
    await tx.query(
      "insert into health_events (workspace_id, scope, scope_id, metric, value, action) values ($1, 'mailbox', $2, 'gmail_send_limit', $3, 'alert')",
      [ws, mailboxId, until],
    );
    await tx.query("select audit_append($1, 'system', null, 'send.quota_paused', $2, $3::jsonb)", [ws, mailboxId, JSON.stringify({ scope: "mailbox", untilMs: until })]);
  });
}

/** A mailbox paused for Gmail's sending limit resumes once the retry time has passed. */
async function resumeQuotaPause(db: Db, ws: string, mailboxId: string, nowMs: number): Promise<void> {
  const r = await db.query<{ v: unknown }>("select value as v from settings_local where name = $1", [quotaUntilSetting(mailboxId)]);
  const until = r.rows[0]?.v;
  if (typeof until !== "number" || nowMs < until) return;
  await db.writeOnce(passKey("send.quota.resume"), async (tx) => {
    await tx.query("update mailboxes set paused_reason = null where id = $1 and paused_reason = 'health'", [mailboxId]);
    await tx.query("delete from settings_local where name = $1", [quotaUntilSetting(mailboxId)]);
    await tx.query(
      "insert into health_events (workspace_id, scope, scope_id, metric, value, action) values ($1, 'mailbox', $2, 'gmail_send_limit', null, 'resume')",
      [ws, mailboxId],
    );
  });
}

// ---- The worker path ----

function gateFailure(g: Awaited<ReturnType<typeof canSend>>): Held | null {
  return g.ok ? null : { result: "held", check: g.check, reason: g.reason };
}

/**
 * Process an outbox row with the gate re-run right before the claim; give back a slot not used.
 * For the re-run the row's own slot is handed back first, so the cap check sees the true room,
 * and is taken again once every check passes (another tab may win it meanwhile: then this one
 * waits at the cap, never over it).
 */
async function runOutbox(db: Db, sendId: string, mailboxId: string, stepId: string | null, ws: string, deps: DispatchDeps): Promise<StepSendOutcome> {
  let lastHold: Held | null = null;
  let quota: RateLimitInfo | null = null;
  const outcome = await oneAtATime(db, mailboxId, () =>
    processSend(db, sendId, {
      ...deps,
      onRateLimit: (info) => {
        quota = info;
      },
      beforeSend: async () => {
        if (!stepId) return { ok: true };
        await releaseRowSlot(db, sendId);
        const again = await canSend(db, { stepId }, deps);
        if (!again.ok) {
          lastHold = { result: "held", check: again.check, reason: again.reason };
          return { ok: false, message: again.reason };
        }
        const slot = await reserveSlot(db, { mailboxId, nowMs: deps.nowMs });
        if (!slot.ok) {
          await writeBlockedReason(db, stepId, GATE_REASONS.cap);
          lastHold = { result: "held", check: "cap", reason: GATE_REASONS.cap };
          return { ok: false, message: GATE_REASONS.cap };
        }
        await attachOrRelease(db, sendId, mailboxId, slot.day, deps.nowMs);
        return { ok: true };
      },
    }),
  );
  await handleQuota(db, ws, mailboxId, quota, deps.nowMs);
  await releaseRowSlot(db, sendId);
  if (outcome.result === "blocked" && outcome.code === "GATE" && lastHold) return lastHold;
  return outcome;
}

/**
 * Send one approved email step: canSend, a daily slot, then the BP-03e outbox. Safe to call
 * again at any time and from several tabs at once: one sends row, at most one email.
 */
export async function sendStep(db: Db, a: { stepId: string }, deps: DispatchDeps): Promise<StepSendOutcome> {
  const step = await loadStep(db, a.stepId);
  if (step?.mailbox_id) await resumeQuotaPause(db, step.workspace_id, step.mailbox_id, deps.nowMs);

  const gate = await canSend(db, { stepId: a.stepId }, deps);
  const held = gateFailure(gate);
  if (held) return held;
  if (!step || step.channel !== "email" || !step.mailbox_id || !step.email) {
    // canSend passed for something that is not an email we can address: hold it (fail closed).
    return { result: "held", check: "email_valid", reason: GATE_REASONS.email_valid };
  }

  // BP-12b (D463): the final message is built (footer, region notice, size and header limits,
  // threading on our own Message-IDs) before a slot is taken; a message that cannot be built is
  // held with its plain reason and never reaches Gmail (EM-12, EM-65).
  const built = await buildStepMessage(db, { stepId: step.id, nowMs: deps.nowMs });
  if (!built.ok) {
    const check: GateCheck = built.code === "FOOTER_MISSING" ? "legal_footer" : "email_valid";
    await writeBlockedReason(db, step.id, built.message);
    return { result: "held", check, reason: built.message };
  }

  const slot = await reserveSlot(db, { mailboxId: step.mailbox_id, nowMs: deps.nowMs });
  if (!slot.ok) {
    await writeBlockedReason(db, step.id, GATE_REASONS.cap);
    return { result: "held", check: "cap", reason: GATE_REASONS.cap };
  }

  let sendId: string;
  try {
    const li = await readLegalIdentity(db, step.workspace_id);
    const from = await db.query<{ a: string }>("select coalesce(nullif(trim(from_address), ''), address) as a from mailboxes where id = $1", [step.mailbox_id]);
    const founder = (from.rows[0]?.a ?? "").toLowerCase();
    if (!li || !founder) {
      await db.writeOnce(passKey("send.slot.giveback"), (tx) => releaseSlotTx(tx, { mailboxId: step.mailbox_id!, day: slot.day }));
      return { result: "held", check: "legal_footer", reason: GATE_REASONS.legal_footer };
    }
    const q = await queueSend(
      db,
      {
        ws: step.workspace_id,
        mailboxId: step.mailbox_id,
        to: step.email,
        // BP-12b: a follow-up keeps the thread's subject and threads on our earlier Message-ID (EM-60).
        subject: built.subject,
        // The same footer as the manual path: sender, postal address, contact, privacy, opt-out (GC-F1).
        text: composeManualEmail(step.body ?? "", li, founder, step.region ?? "unknown"),
        threadId: built.threadId,
        inReplyTo: built.inReplyTo,
        sendKey: await sendKeyOf(db, step),
        kind: step.step_no > 1 || step.earlier_sent ? "follow_up" : "first_touch",
        stepId: step.id,
        personId: step.person_id,
        accountId: step.account_id,
      },
      { nowMs: deps.nowMs },
    );
    sendId = q.sendId;
  } catch (e) {
    await db.writeOnce(passKey("send.slot.giveback"), (tx) => releaseSlotTx(tx, { mailboxId: step.mailbox_id!, day: slot.day }));
    throw e;
  }
  await attachOrRelease(db, sendId, step.mailbox_id, slot.day, deps.nowMs);
  return runOutbox(db, sendId, step.mailbox_id, step.id, step.workspace_id, deps);
}

/**
 * SEND.unknown.decide through the gate: "It was sent" records the founder's word (BP-03e);
 * "Send again" runs canSend first and is refused with the gate's reason when it fails. A
 * re-queued row waits for the next worker pass (which re-runs the gate before any Gmail call).
 */
export async function decideUnknownSend(
  db: Db,
  ctx: ActionContext,
  input: { sendId: string; choice: "sent" | "send_again" },
  deps: DispatchDeps,
): Promise<ActionResult<{ status: SendStatus; closedBy: "sent_folder" | "owner" }>> {
  if (input.choice === "send_again") {
    const row = await db.query<{ step_id: string | null }>("select step_id from sends where id = $1 and workspace_id = $2", [input.sendId, ctx.ws]);
    if (!row.rows.length) return { ok: false, code: "invalid", message: "This email is no longer waiting for you." };
    const stepId = row.rows[0].step_id;
    if (stepId) {
      const g = await canSend(db, { stepId }, deps);
      // The row still holds the slot it took for the first try, so the daily limit is not a
      // reason to refuse; every other check is.
      if (!g.ok && g.check === "cap") await writeBlockedReason(db, stepId, null);
      else if (!g.ok) return { ok: false, code: "invalid", message: g.reason };
    }
  }
  return decideUnknown(db, ctx, input, { gmail: deps.gmail, nowMs: deps.nowMs });
}
