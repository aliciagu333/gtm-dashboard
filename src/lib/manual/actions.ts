/**
 * The manual path, "Copy and send yourself" (F-S4-01, GC-D7, D440). No Google Cloud steps and
 * no connected mailbox: the founder copies each due email, sends it from their own email app,
 * presses "Mark sent", and pastes any reply with "They replied".
 *
 * Step path with the existing statuses: approved and due -> to_paste ("Copy email") -> pasted
 * (copied) -> marked_sent ("Mark sent", time stored). "They replied" stores a replies row with
 * source 'manual' (body in reply_bodies, untrusted) and cancels the account's unsent steps.
 * The copied text always carries the full footer: sender identity, postal address, contact,
 * privacy line, the opt-out line and the mailto unsubscribe link (GC-F1, GC-D6). A step that is
 * not ready to send (legal identity, region, first-touch subject, suppression) is never copied.
 * While yesterday's manual sends have not been checked for replies, Copy is refused (GC-D7).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { readLegalIdentity, type LegalIdentity } from "../legal/identity";
import { sendReadiness } from "../compliance/readiness";
import { regionNotice, type Region } from "../compliance/region";
import { OPT_OUT_LINE, optOutFooter, unsubscribeMailto } from "../compliance/optout";
import { isSuppressedTarget } from "../suppression/check";
import { reserveManualSlotTx, reserveSlotTx } from "../send/caps";
import { GATE_REASONS } from "../send/gate";
import { manualCopiedSetting } from "./reminders";
import { handleReplyText } from "../optout/inbound";

const DAY_MS = 24 * 60 * 60 * 1000;

/** settings_local row holding the signed-in founder's address (written at sign-in). */
export const FOUNDER_ADDRESS_SETTING = "founder_email";
const replyCheckSetting = (ws: string) => `manual_reply_check_answered:${ws}`;

export const MANUAL_MESSAGES = {
  notFound: "We couldn't find this email.",
  notDue: "This email isn't due yet.",
  notCopyable: "This email can't be copied now.",
  replyCheck: "First answer \"Any replies to these?\" for the emails you sent yesterday.",
  notCopied: "Copy the email and send it first, then mark it sent.",
  notSent: "Mark the email sent first, then add their reply.",
  emptyReply: "Paste their reply so we can read it",
  checkNotFound: "This question was already answered.",
  /** The send gate's own words (JOB-42: manual sends pass the same suppression check). */
  suppressed: GATE_REASONS.suppression,
  /** F-S4-01, JOB-41: "Mark sent" counts like any email and stops at the daily limit (GC-B1, GC-B2). */
  overCap: "Today's limit reached, send tomorrow",
  noFounder: "Sign in again so we can add your address to the footer.",
  noLegal: "Add your legal details before copying an email.",
} as const;

class ManualRefusal extends Error {}

function refusal(e: unknown): { ok: false; code: "invalid"; message: string } {
  if (e instanceof ManualRefusal) return { ok: false, code: "invalid", message: e.message };
  throw e;
}

type Reader = Pick<PgClient, "query">;

interface StepInfo {
  id: string;
  status: string;
  channel: string;
  day_offset: number;
  sequence_id: string;
  account_id: string;
  person_id: string | null;
  email: string | null;
  region: Region | null;
  subject: string | null;
  body: string | null;
  first_sent_ms: number | null;
}

async function loadStep(db: Reader, ws: string, stepId: string): Promise<StepInfo | null> {
  const r = await db.query<StepInfo>(
    `select st.id, st.status, st.channel, st.day_offset, st.sequence_id, s.account_id, st.person_id, p.email, p.region,
            mb.subject, mb.body,
            (select (extract(epoch from min(f.sent_at)) * 1000)::float8 from sequence_steps f
              where f.sequence_id = st.sequence_id and f.sent_at is not null) as first_sent_ms
       from sequence_steps st
       join sequences s on s.id = st.sequence_id
       left join people p on p.id = st.person_id
       left join lateral (select subject, body from message_bodies m where m.step_id = st.id
                          order by m.version desc, m.created_at desc, m.id desc limit 1) mb on true
      where st.id = $1 and st.workspace_id = $2`,
    [stepId, ws],
  );
  return r.rows[0] ?? null;
}

/** Due: the first email once approved; a follow-up `day_offset` days after the first email was sent. */
function isDue(s: Pick<StepInfo, "day_offset" | "first_sent_ms">, nowMs: number): boolean {
  const offset = Number(s.day_offset);
  if (offset <= 0) return true;
  if (s.first_sent_ms === null || s.first_sent_ms === undefined) return false;
  return Number(s.first_sent_ms) + offset * DAY_MS <= nowMs;
}

/** The signed-in founder's address: given, else the one stored at sign-in, else a connected mailbox's. */
export async function readFounderAddress(db: Reader, ws: string, given?: string | null): Promise<string | null> {
  if (given && given.trim()) return given.trim().toLowerCase();
  const s = await db.query<{ v: unknown }>("select value as v from settings_local where name = $1", [FOUNDER_ADDRESS_SETTING]);
  const v = s.rows[0]?.v;
  if (typeof v === "string" && v.trim()) return v.trim().toLowerCase();
  const m = await db.query<{ a: string | null }>(
    "select coalesce(from_address, address) as a from mailboxes where workspace_id = $1 order by created_at limit 1",
    [ws],
  );
  return m.rows[0]?.a?.trim().toLowerCase() || null;
}

/** The footer every copied email carries (sender, address, contact, privacy, opt-out + mailto link). */
export function manualFooter(li: LegalIdentity, founder: string): string {
  return [
    "--",
    li.legalEntity,
    li.postalAddress,
    `Contact: ${founder}`,
    `Privacy: ${li.privacyUrl}`,
    optOutFooter(founder),
  ].join("\n");
}

/** Body, then the region notice (EU/UK/Other), then the footer. Never the footer twice. */
export function composeManualEmail(body: string, li: LegalIdentity, founder: string, region: Region): string {
  const parts = [body.trimEnd()];
  const notice = regionNotice(region);
  if (notice && !body.includes(notice)) parts.push(notice);
  const hasFooter =
    body.includes(li.legalEntity) &&
    body.includes(li.postalAddress) &&
    body.includes(li.privacyUrl) &&
    body.includes(founder) &&
    body.includes(OPT_OUT_LINE) &&
    body.includes(unsubscribeMailto(founder));
  if (!hasFooter) parts.push(manualFooter(li, founder));
  return parts.join("\n\n");
}

async function answeredAtMs(db: Reader, ws: string): Promise<number | null> {
  const r = await db.query<{ v: unknown }>("select value as v from settings_local where name = $1", [replyCheckSetting(ws)]);
  const v = r.rows[0]?.v;
  return typeof v === "number" ? v : null;
}

const startOfUtcDay = (ms: number) => Math.floor(ms / DAY_MS) * DAY_MS;

/**
 * BP-13 (GC-D7): one "Did anyone reply or ask you to stop?" question per item sent by hand, kept
 * as a reply_checks row of kind 'manual'. reply_checks has no step column, so the item's step id
 * is kept in history_id (unused by manual checks) as "step:<id>".
 */
export const MANUAL_ITEM_PREFIX = "step:";
export const manualItemRef = (stepId: string) => `${MANUAL_ITEM_PREFIX}${stepId}`;

/**
 * The legacy daily question (BP-11): an email marked sent before today, not covered by an answer
 * and with no per-item question of its own, whose person has not replied since.
 */
const LEGACY_OPEN_SQL = `
  select 1 from sequence_steps st
   where st.workspace_id = $1 and st.status = 'marked_sent' and st.sent_at is not null
     and st.sent_at < to_timestamp($2 / 1000.0)
     and ($3::float8 is null or st.sent_at > to_timestamp($3::float8 / 1000.0))
     and not exists (select 1 from reply_checks rc where rc.workspace_id = st.workspace_id and rc.kind = 'manual'
                       and rc.history_id = '${MANUAL_ITEM_PREFIX}' || st.id::text)
     and not exists (select 1 from replies r where r.workspace_id = st.workspace_id and r.person_id = st.person_id
                       and r.received_at >= st.sent_at)`;

/**
 * "Any replies to these?" is open while a per-item question is unanswered, or an email marked
 * sent before today has not been covered by an answer yet and its person has not replied since (GC-D7).
 */
export async function replyCheckOpen(db: Reader, a: { ws: string; nowMs: number }): Promise<boolean> {
  const answered = await answeredAtMs(db, a.ws);
  const r = await db.query<{ open: boolean }>(
    `select exists(select 1 from reply_checks rc where rc.workspace_id = $1 and rc.kind = 'manual' and rc.answered_at is null)
         or exists(${LEGACY_OPEN_SQL}) as open`,
    [a.ws, startOfUtcDay(a.nowMs), answered],
  );
  return r.rows[0]?.open === true;
}

/** GC-D7: all sends to the account wait while a question about one of its items is unanswered. */
async function accountCheckOpen(db: Reader, ws: string, accountId: string): Promise<boolean> {
  const r = await db.query<{ open: boolean }>(
    `select exists(
       select 1 from reply_checks rc
         join sequence_steps st on rc.history_id = '${MANUAL_ITEM_PREFIX}' || st.id::text
         join sequences s on s.id = st.sequence_id
        where rc.workspace_id = $1 and rc.kind = 'manual' and rc.answered_at is null and s.account_id = $2) as open`,
    [ws, accountId],
  );
  return r.rows[0]?.open === true;
}

async function legacyCheckOpen(db: Reader, ws: string, nowMs: number): Promise<boolean> {
  const r = await db.query<{ open: boolean }>(`select exists(${LEGACY_OPEN_SQL}) as open`, [ws, startOfUtcDay(nowMs), await answeredAtMs(db, ws)]);
  return r.rows[0]?.open === true;
}

/**
 * The daily job's part (GC-D7): one open question per email marked sent by hand that has not been
 * asked about (nor covered by a whole-day answer, nor already replied to). Returns how many opened.
 */
export async function openManualReplyChecks(db: Db, a: { ws: string; nowMs: number }): Promise<number> {
  const answered = await answeredAtMs(db, a.ws);
  const r = await db.writeOnce(`manual.reply_checks:${a.ws}:${globalThis.crypto.randomUUID()}`, async (tx) => {
    const ins = await tx.query<{ id: string }>(
      `insert into reply_checks (workspace_id, kind, history_id, checked_at)
       select st.workspace_id, 'manual', '${MANUAL_ITEM_PREFIX}' || st.id::text, to_timestamp($2 / 1000.0)
         from sequence_steps st
        where st.workspace_id = $1 and st.status = 'marked_sent' and st.sent_at is not null
          and st.sent_at <= to_timestamp($2 / 1000.0)
          and ($3::float8 is null or st.sent_at > to_timestamp($3::float8 / 1000.0))
          and not exists (select 1 from reply_checks rc where rc.workspace_id = st.workspace_id and rc.kind = 'manual'
                            and rc.history_id = '${MANUAL_ITEM_PREFIX}' || st.id::text)
          and not exists (select 1 from replies r where r.workspace_id = st.workspace_id and r.person_id = st.person_id
                            and r.received_at >= st.sent_at)
        order by st.sent_at, st.id
       returning id`,
      [a.ws, a.nowMs, answered],
    );
    if (ins.rows.length > 0) {
      await tx.query("select audit_append($1, 'system', null, 'manual.reply_check_open', null, $2::jsonb)", [a.ws, JSON.stringify({ opened: ins.rows.length })]);
    }
    return ins.rows.length;
  });
  return r.result ?? 0;
}

/** MANUAL.copy: the email text to paste; moves to_paste (or approved and due) -> pasted. */
export async function copyEmail(
  db: Db,
  ctx: ActionContext,
  a: { stepId: string; idempotencyId: string; nowMs: number; founderEmail?: string },
): Promise<ActionResult<{ subject: string; text: string }>> {
  const step = await loadStep(db, ctx.ws, a.stepId);
  if (!step || step.channel !== "email") return refusal(new ManualRefusal(MANUAL_MESSAGES.notFound));
  // JOB-42: suppression first, so a person who opted out is named as the reason (their steps
  // are also cancelled by the opt-out itself).
  if (step.email && (await isSuppressedTarget(db, { email: step.email }))) return refusal(new ManualRefusal(MANUAL_MESSAGES.suppressed));
  if (!["to_paste", "pasted", "approved"].includes(step.status)) return refusal(new ManualRefusal(MANUAL_MESSAGES.notCopyable));
  if (step.status === "approved" && !isDue(step, a.nowMs)) return refusal(new ManualRefusal(MANUAL_MESSAGES.notDue));
  if ((await accountCheckOpen(db, ctx.ws, step.account_id)) || (await legacyCheckOpen(db, ctx.ws, a.nowMs))) {
    return refusal(new ManualRefusal(MANUAL_MESSAGES.replyCheck));
  }
  const ready = await sendReadiness(db, { ws: ctx.ws, stepId: a.stepId });
  if (!ready.ok) return { ok: false, code: "invalid", message: ready.blocks[0]?.message ?? MANUAL_MESSAGES.notCopyable };
  const li = await readLegalIdentity(db, ctx.ws);
  if (!li) return refusal(new ManualRefusal(MANUAL_MESSAGES.noLegal));
  const founder = await readFounderAddress(db, ctx.ws, a.founderEmail);
  if (!founder) return refusal(new ManualRefusal(MANUAL_MESSAGES.noFounder));

  const data = { subject: step.subject ?? "", text: composeManualEmail(step.body ?? "", li, founder, step.region ?? "unknown") };
  const r = await runAction(db, ctx, {
    name: "manual.copy",
    idempotencyId: a.idempotencyId,
    subject: a.stepId,
    run: async (tx) => {
      const u = await tx.query(
        "update sequence_steps set status = 'pasted' where id = $1 and workspace_id = $2 and status in ('to_paste','pasted','approved') returning id",
        [a.stepId, ctx.ws],
      );
      if (u.rows.length === 0) throw new ManualRefusal(MANUAL_MESSAGES.notCopyable);
      // JOB-41: when it was copied, so an unconfirmed copy shows a reminder after 48 h.
      await tx.query(
        "insert into settings_local (name, value) values ($1, $2::jsonb) on conflict (name) do update set value = excluded.value, updated_at = now()",
        [manualCopiedSetting(a.stepId), JSON.stringify(a.nowMs)],
      );
      return data;
    },
  }).catch(refusal);
  // A replay changes nothing but still hands back the same text to show.
  return r.ok ? { ...r, data } : r;
}

/** The mailbox a manual email counts against: the sequence's pinned one, else the workspace's first. */
async function manualMailbox(db: Reader, ws: string, stepId: string): Promise<string | null> {
  const r = await db.query<{ id: string | null }>(
    `select coalesce(
       (select s.mailbox_id from sequence_steps st join sequences s on s.id = st.sequence_id where st.id = $2 and st.workspace_id = $1),
       (select m.id from mailboxes m where m.workspace_id = $1 order by m.created_at, m.id limit 1)) as id`,
    [ws, stepId],
  );
  return r.rows[0]?.id ?? null;
}

/**
 * MANUAL.mark_sent: pasted -> marked_sent with the time it was sent. The email takes a daily
 * slot on its mailbox and domain in the same transaction (GC-B2); over the cap it is refused
 * and nothing changes (F-S4-01, JOB-42). The person is re-checked against suppression.
 */
export async function markSent(
  db: Db,
  ctx: ActionContext,
  a: { stepId: string; idempotencyId: string; nowMs: number },
): Promise<ActionResult<{ sentAtMs: number }>> {
  return runAction(db, ctx, {
    name: "manual.mark_sent",
    idempotencyId: a.idempotencyId,
    subject: a.stepId,
    run: async (tx) => {
      const u = await tx.query(
        "update sequence_steps set status = 'marked_sent', sent_at = to_timestamp($3 / 1000.0) where id = $1 and workspace_id = $2 and status = 'pasted' returning id",
        [a.stepId, ctx.ws, a.nowMs],
      );
      if (u.rows.length === 0) throw new ManualRefusal(MANUAL_MESSAGES.notCopied);
      const step = await loadStep(tx, ctx.ws, a.stepId);
      if (step?.email && (await isSuppressedTarget(tx, { email: step.email }))) throw new ManualRefusal(MANUAL_MESSAGES.suppressed);
      const mailboxId = await manualMailbox(tx, ctx.ws, a.stepId);
      // Every email counts (GC-B2): with no mailbox it counts on the manual counter (D455).
      const slot = mailboxId
        ? await reserveSlotTx(tx, { mailboxId, nowMs: a.nowMs })
        : await reserveManualSlotTx(tx, { ws: ctx.ws, founderEmail: await readFounderAddress(tx, ctx.ws), nowMs: a.nowMs });
      if (!slot.ok) throw new ManualRefusal(MANUAL_MESSAGES.overCap);
      await tx.query("delete from settings_local where name = $1", [manualCopiedSetting(a.stepId)]);
      return { sentAtMs: a.nowMs };
    },
  }).catch(refusal);
}

/** MANUAL.replied: stores the pasted reply (source manual) and stops the account's unsent steps. */
export async function theyReplied(
  db: Db,
  ctx: ActionContext,
  a: { stepId: string; text: string; idempotencyId: string; nowMs: number },
): Promise<ActionResult<{ replyId: string }>> {
  const r = await runAction(db, ctx, {
    name: "manual.replied",
    idempotencyId: a.idempotencyId,
    subject: a.stepId,
    input: a,
    validate: (i) => (typeof (i as typeof a).text === "string" && (i as typeof a).text.trim().length > 0 ? true : MANUAL_MESSAGES.emptyReply),
    run: async (tx) => {
      const step = await loadStep(tx, ctx.ws, a.stepId);
      if (!step || !["marked_sent", "pasted"].includes(step.status)) throw new ManualRefusal(MANUAL_MESSAGES.notSent);
      const replyId = globalThis.crypto.randomUUID();
      await storeManualReply(tx, ctx.ws, step, replyId, a.text.trim(), a.nowMs);
      return { replyId };
    },
  }).catch(refusal);
  // Every pasted reply passes the opt-out keyword net (GC-D1, EM-45); idempotent per person and time.
  const personId = r.ok && r.data ? (await loadStep(db, ctx.ws, a.stepId))?.person_id : null;
  if (r.ok && r.data && personId) {
    await handleReplyText(db, ctx.ws, { personId, channel: "email", text: a.text, receivedAtMs: a.nowMs, replyId: r.data.replyId });
  }
  return r;
}

export type ReplyCheckAnswer =
  /** BP-11: "None yet" for the whole day's question (also closes every open per-item question). */
  | { checkId?: undefined; answer: "none_yet"; text?: undefined; idempotencyId: string; nowMs: number }
  /** BP-13 (MANUAL.check): one item, "No" or "Yes, paste it" with their reply. */
  | { checkId: string; answer: "none_yet" | "replied"; text?: string; idempotencyId: string; nowMs: number };

function validAnswer(i: unknown): true | string {
  const a = i as ReplyCheckAnswer;
  if (!a || (a.answer !== "none_yet" && a.answer !== "replied")) return "Pick an answer.";
  if (a.answer === "replied") {
    if (typeof a.checkId !== "string" || !a.checkId) return "Pick an answer.";
    if (typeof a.text !== "string" || a.text.trim().length === 0) return MANUAL_MESSAGES.emptyReply;
  }
  return true;
}

/**
 * MANUAL.check: answer "Did anyone reply or ask you to stop?". "No" closes the item; "Yes, paste
 * it" stores their reply (source manual, body kept apart, untrusted), stops the account's unsent
 * steps, closes the item, and runs the reply through the opt-out keyword net (EM-45) so a stop
 * request suppresses the person at once. Owner only; every answer is one audit row.
 */
export async function answerReplyCheck(db: Db, ctx: ActionContext, a: ReplyCheckAnswer): Promise<ActionResult<{ answeredAtMs: number; replyId?: string }>> {
  let netInput: { personId: string; replyId: string } | null = null;
  const r = await runAction(db, ctx, {
    name: "manual.reply_check",
    idempotencyId: a.idempotencyId,
    subject: a.checkId,
    input: a,
    validate: validAnswer,
    run: async (tx) => {
      if (!a.checkId) {
        await tx.query(
          "insert into settings_local (name, value) values ($1, $2::jsonb) on conflict (name) do update set value = excluded.value, updated_at = now()",
          [replyCheckSetting(ctx.ws), JSON.stringify(a.nowMs)],
        );
        await tx.query(
          "update reply_checks set answer = 'none_yet', answered_at = to_timestamp($2 / 1000.0) where workspace_id = $1 and kind = 'manual' and answered_at is null",
          [ctx.ws, a.nowMs],
        );
        return { answeredAtMs: a.nowMs };
      }
      const c = await tx.query<{ ref: string | null }>(
        "select history_id as ref from reply_checks where id = $1 and workspace_id = $2 and kind = 'manual' and answered_at is null for update",
        [a.checkId, ctx.ws],
      );
      if (!c.rows[0]) throw new ManualRefusal(MANUAL_MESSAGES.checkNotFound);
      let replyId: string | undefined;
      if (a.answer === "replied") {
        const ref = c.rows[0].ref ?? "";
        const step = ref.startsWith(MANUAL_ITEM_PREFIX) ? await loadStep(tx, ctx.ws, ref.slice(MANUAL_ITEM_PREFIX.length)) : null;
        if (!step || !step.person_id) throw new ManualRefusal(MANUAL_MESSAGES.notFound);
        replyId = globalThis.crypto.randomUUID();
        await storeManualReply(tx, ctx.ws, step, replyId, (a.text ?? "").trim(), a.nowMs);
        netInput = { personId: step.person_id, replyId };
      }
      await tx.query("update reply_checks set answer = $2, answered_at = to_timestamp($3 / 1000.0) where id = $1", [a.checkId, a.answer, a.nowMs]);
      return replyId ? { answeredAtMs: a.nowMs, replyId } : { answeredAtMs: a.nowMs };
    },
  }).catch(refusal);
  // The opt-out net runs on every pasted reply (idempotent per person and time, so a retry after
  // a crash between the two writes still applies it).
  const net = netInput as { personId: string; replyId: string } | null;
  if (r.ok && net && a.text) {
    await handleReplyText(db, ctx.ws, { personId: net.personId, channel: "email", text: a.text, receivedAtMs: a.nowMs, replyId: net.replyId });
  }
  return r;
}

/** A pasted reply: the replies row (source manual), its body apart, and the account's unsent steps stopped. */
async function storeManualReply(tx: PgClient, ws: string, step: StepInfo, replyId: string, text: string, nowMs: number): Promise<void> {
  await tx.query(
    `insert into replies (id, workspace_id, person_id, account_id, step_id, provider_message_id, thread_id, from_address, received_at, source)
       values ($1, $2, $3, $4, $5, $6, $7, $8, to_timestamp($9 / 1000.0), 'manual')`,
    [replyId, ws, step.person_id, step.account_id, step.id, `manual:${replyId}`, `manual:${step.sequence_id}`, step.email ?? "unknown", nowMs],
  );
  await tx.query("insert into reply_bodies (reply_id, workspace_id, body_text) values ($1, $2, $3)", [replyId, ws, text]);
  // The reply trigger stops the account too; this keeps the rule explicit here (F-S4-01).
  await tx.query(
    `update sequence_steps st set status = 'cancelled', cancel_reason = 'reply'
      where st.workspace_id = $1
        and st.status in ('draft','ready','approved','scheduled','preflight','blocked','to_paste','pasted')
        and st.sequence_id in (select s.id from sequences s where s.account_id = $2)`,
    [ws, step.account_id],
  );
}

/** Manual mode only: approved email steps that are due become to_paste. Returns how many moved. */
export async function refreshManualQueue(db: Db, a: { ws: string; nowMs: number }): Promise<number> {
  const mode = (await db.query<{ m: string | null }>("select send_mode as m from workspaces where id = $1", [a.ws])).rows[0]?.m;
  if (mode !== "manual") return 0;
  const c = await db.query<{ id: string; day_offset: number; first_sent_ms: number | null }>(
    `select st.id, st.day_offset,
            (select (extract(epoch from min(f.sent_at)) * 1000)::float8 from sequence_steps f
              where f.sequence_id = st.sequence_id and f.sent_at is not null) as first_sent_ms
       from sequence_steps st
      where st.workspace_id = $1 and st.status = 'approved' and st.channel = 'email'`,
    [a.ws],
  );
  const due = c.rows.filter((s) => isDue(s, a.nowMs)).map((s) => s.id);
  if (due.length === 0) return 0;
  const r = await db.writeOnce(`manual.queue:${a.ws}:${globalThis.crypto.randomUUID()}`, async (tx) => {
    const u = await tx.query("update sequence_steps set status = 'to_paste' where workspace_id = $1 and status = 'approved' and id = any($2::uuid[]) returning id", [
      a.ws,
      due,
    ]);
    if (u.rows.length > 0) {
      await tx.query("select audit_append($1, $2, $3, $4, $5, $6::jsonb)", [a.ws, "system", null, "manual.queue", null, JSON.stringify({ moved: u.rows.length })]);
    }
    return u.rows.length;
  });
  return r.result ?? 0;
}
