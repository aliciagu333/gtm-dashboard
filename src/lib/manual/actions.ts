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
 * "Any replies to these?" is open when an email marked sent before today has not been covered by
 * an answer yet and its person has not replied since (GC-D7).
 */
export async function replyCheckOpen(db: Reader, a: { ws: string; nowMs: number }): Promise<boolean> {
  const answered = await answeredAtMs(db, a.ws);
  const r = await db.query<{ open: boolean }>(
    `select exists(
       select 1 from sequence_steps st
        where st.workspace_id = $1 and st.status = 'marked_sent' and st.sent_at is not null
          and st.sent_at < to_timestamp($2 / 1000.0)
          and ($3::float8 is null or st.sent_at > to_timestamp($3::float8 / 1000.0))
          and not exists (select 1 from replies r where r.workspace_id = st.workspace_id and r.person_id = st.person_id
                            and r.received_at >= st.sent_at)
     ) as open`,
    [a.ws, startOfUtcDay(a.nowMs), answered],
  );
  return r.rows[0]?.open === true;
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
  if (await replyCheckOpen(db, { ws: ctx.ws, nowMs: a.nowMs })) return refusal(new ManualRefusal(MANUAL_MESSAGES.replyCheck));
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
  return runAction(db, ctx, {
    name: "manual.replied",
    idempotencyId: a.idempotencyId,
    subject: a.stepId,
    input: a,
    validate: (i) => (typeof (i as typeof a).text === "string" && (i as typeof a).text.trim().length > 0 ? true : MANUAL_MESSAGES.emptyReply),
    run: async (tx) => {
      const step = await loadStep(tx, ctx.ws, a.stepId);
      if (!step || !["marked_sent", "pasted"].includes(step.status)) throw new ManualRefusal(MANUAL_MESSAGES.notSent);
      const replyId = globalThis.crypto.randomUUID();
      await tx.query(
        `insert into replies (id, workspace_id, person_id, account_id, step_id, provider_message_id, thread_id, from_address, received_at, source)
           values ($1, $2, $3, $4, $5, $6, $7, $8, to_timestamp($9 / 1000.0), 'manual')`,
        [replyId, ctx.ws, step.person_id, step.account_id, step.id, `manual:${replyId}`, `manual:${step.sequence_id}`, step.email ?? "unknown", a.nowMs],
      );
      await tx.query("insert into reply_bodies (reply_id, workspace_id, body_text) values ($1, $2, $3)", [replyId, ctx.ws, a.text.trim()]);
      // The reply trigger stops the account too; this keeps the rule explicit here (F-S4-01).
      await tx.query(
        `update sequence_steps st set status = 'cancelled', cancel_reason = 'reply'
          where st.workspace_id = $1
            and st.status in ('draft','ready','approved','scheduled','preflight','blocked','to_paste','pasted')
            and st.sequence_id in (select s.id from sequences s where s.account_id = $2)`,
        [ctx.ws, step.account_id],
      );
      return { replyId };
    },
  }).catch(refusal);
}

/** The daily "Any replies to these?" answer: "None yet" closes the check for everything sent so far. */
export async function answerReplyCheck(
  db: Db,
  ctx: ActionContext,
  a: { answer: "none_yet"; idempotencyId: string; nowMs: number },
): Promise<ActionResult<{ answeredAtMs: number }>> {
  return runAction(db, ctx, {
    name: "manual.reply_check",
    idempotencyId: a.idempotencyId,
    input: a,
    validate: (i) => ((i as typeof a).answer === "none_yet" ? true : "Pick an answer."),
    run: async (tx) => {
      await tx.query(
        "insert into settings_local (name, value) values ($1, $2::jsonb) on conflict (name) do update set value = excluded.value, updated_at = now()",
        [replyCheckSetting(ctx.ws), JSON.stringify(a.nowMs)],
      );
      return { answeredAtMs: a.nowMs };
    },
  });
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
