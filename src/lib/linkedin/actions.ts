// BP-14 actions, each through the one action wrapper (BR-3: Owner only in v1, idempotent, one
// audit row): copy recorded (LI.copy_open), Mark sent (LI.mark_sent), They replied
// (LI.they_replied, D490), the assisted-paste notice (LI.assist.enable), the extension's pasted
// report (LI.assist.paste) and the daily limit (LI.cap.set). No action here sends anything or
// touches LinkedIn: the founder presses Send (GC-H1). LinkedIn steps never write a sends row, so
// they never count toward the email cap.
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionCode } from "../db/action";
import { sha256Hex } from "../backup/crypto";
import { isOptOut } from "../jobs/optout";
import { NotBuiltError } from "../contracts/providers";
import { linkedinItem, linkedinSettings, pasteCountToday, dayStartOf } from "./list";
import { NOTICE_VERSION, MAX_DAILY_CAP } from "./assist";
import { suppressTarget } from "./upstream";

export type LiCode = ActionCode | "refused" | "not_found";
export type LiResult<T = null> = { ok: true; applied: boolean; data: T | null } | { ok: false; code: LiCode; message: string };

const ts = (ms: number) => ms / 1000;
const refused = (message: string): LiResult<never> => ({ ok: false, code: "refused", message });
const notFound: LiResult<never> = { ok: false, code: "not_found", message: "That LinkedIn step isn't there any more. Reload the list." };

export async function messageHash(text: string): Promise<string> {
  return sha256Hex(new TextEncoder().encode(text));
}

async function logAction(
  tx: Pick<PgClient, "query">,
  row: {
    ws: string;
    stepId: string;
    personId: string | null;
    hash: string;
    action: "copied" | "opened" | "pasted" | "marked_sent" | "skipped";
    method: "copy_open" | "extension" | "manual";
    nowMs: number;
    extensionVersion?: string | null;
    dailyCount?: number | null;
    consentVersion?: string | null;
    consentAt?: string | null;
  },
): Promise<void> {
  await tx.query(
    `insert into linkedin_actions (workspace_id, step_id, person_id, message_hash, action, method, extension_version, daily_count, consent_version, consent_at, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::timestamptz, to_timestamp($11))`,
    [row.ws, row.stepId, row.personId, row.hash, row.action, row.method, row.extensionVersion ?? null, row.dailyCount ?? null, row.consentVersion ?? null, row.consentAt ?? null, ts(row.nowMs)],
  );
}

const METHODS = ["copy_open", "extension", "manual"] as const;
type Method = (typeof METHODS)[number];

/** LI.copy_open (and the hand-over to the extension): canCopy is checked again on click, so a
 * stale tab is refused (GC-J2). Logs `copied` with the message hash (never the text) and moves an
 * approved step to to_paste. Nothing is sent. */
export async function markCopied(
  db: Db,
  ctx: ActionContext,
  i: { stepId: string; method: Method; idempotencyId: string; nowMs: number },
): Promise<LiResult> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the workspace Owner can do that." };
  if (!METHODS.includes(i.method)) return { ok: false, code: "invalid", message: "That copy method isn't valid." };
  const item = await linkedinItem(db, ctx.ws, i.stepId);
  if (!item || !["approved", "to_paste", "pasted"].includes(item.status)) return notFound;
  if (!item.verdict.ok) return refused(item.verdict.message);
  const hash = await messageHash(item.message);
  return runAction<null>(db, ctx, {
    name: "linkedin.copy",
    idempotencyId: i.idempotencyId,
    subject: i.stepId,
    input: i,
    run: async (tx) => {
      await logAction(tx, { ws: ctx.ws, stepId: i.stepId, personId: item.personId, hash, action: "copied", method: i.method, nowMs: i.nowMs });
      await tx.query("update sequence_steps set status = 'to_paste' where id = $1 and status = 'approved'", [i.stepId]);
      return null;
    },
  });
}

/** LI.mark_sent (human only): to_paste or pasted → marked_sent, logged. BP-12b's guard moves a
 * first-touch account approved → in_sequence once (D169). */
export async function linkedinMarkSent(db: Db, ctx: ActionContext, i: { stepId: string; idempotencyId: string; nowMs: number }): Promise<LiResult> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the workspace Owner can do that." };
  const item = await linkedinItem(db, ctx.ws, i.stepId);
  if (!item) return notFound;
  const hash = await messageHash(item.message);
  const replay = item.status === "marked_sent";
  if (!replay && !["to_paste", "pasted"].includes(item.status)) return refused("Copy the message first, then mark it sent.");
  return runAction<null>(db, ctx, {
    name: "linkedin.mark_sent",
    idempotencyId: i.idempotencyId,
    subject: i.stepId,
    input: i,
    run: async (tx) => {
      const r = await tx.query<{ id: string }>(
        "update sequence_steps set status = 'marked_sent', sent_at = to_timestamp($2) where id = $1 and status in ('to_paste','pasted') returning id",
        [i.stepId, ts(i.nowMs)],
      );
      if (r.rows.length > 0) {
        await logAction(tx, { ws: ctx.ws, stepId: i.stepId, personId: item.personId, hash, action: "marked_sent", method: "manual", nowMs: i.nowMs });
      }
      return null;
    },
  });
}

/** Undo of Mark sent (the toast's Undo): marked_sent → to_paste. The account keeps its status. */
export async function undoMarkSent(db: Db, ctx: ActionContext, i: { stepId: string; idempotencyId: string }): Promise<LiResult> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the workspace Owner can do that." };
  return runAction<null>(db, ctx, {
    name: "linkedin.mark_sent.undo",
    idempotencyId: i.idempotencyId,
    subject: i.stepId,
    input: i,
    run: async (tx) => {
      await tx.query("update sequence_steps set status = 'to_paste', sent_at = null where id = $1 and status = 'marked_sent'", [i.stepId]);
      return null;
    },
  });
}

const UNSENT = ["draft", "ready", "approved", "scheduled", "preflight", "blocked", "to_paste", "pasted"];

/** LI.they_replied (D490): the pasted text is a founder-input reply (untrusted, kept in
 * reply_bodies) that stops every unsent step of the account at once. It passes the same STOP
 * keyword net as email (EM-45, code only, no model call) first: an opt-out also suppresses the
 * person for good (GC-D1). */
export async function linkedinTheyReplied(
  db: Db,
  ctx: ActionContext,
  i: { stepId: string; text: string; idempotencyId: string; nowMs: number },
): Promise<LiResult<{ replyId: string; optOut: boolean }>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the workspace Owner can do that." };
  const text = typeof i.text === "string" ? i.text.trim() : "";
  if (text.length === 0) return { ok: false, code: "invalid", message: "Paste their reply first." };
  if (text.length > 20_000) return { ok: false, code: "invalid", message: "That reply is too long to save." };
  const item = await linkedinItem(db, ctx.ws, i.stepId);
  if (!item) return notFound;
  const optOut = isOptOut(text);
  const email = item.personId
    ? (await db.query<{ email: string | null }>("select email from people where id = $1", [item.personId])).rows[0]?.email ?? null
    : null;
  const r = await runAction<{ replyId: string; optOut: boolean }>(db, ctx, {
    name: optOut ? "linkedin.reply.opt_out" : "linkedin.reply",
    idempotencyId: i.idempotencyId,
    subject: i.stepId,
    input: { stepId: i.stepId },
    run: async (tx) => {
      const reply = await tx.query<{ id: string }>(
        `insert into replies (workspace_id, person_id, account_id, step_id, provider_message_id, thread_id, from_address, received_at, source, status, intent)
         values ($1, $2, $3, $4, 'linkedin-' || gen_random_uuid()::text, $8, $5, to_timestamp($6), 'founder_input', 'captured', $7)
         returning id`,
        [ctx.ws, item.personId, item.accountId, i.stepId, email ?? "linkedin", ts(i.nowMs), optOut ? "unsubscribe" : null, `linkedin-${i.stepId}`],
      );
      const replyId = reply.rows[0].id;
      await tx.query("insert into reply_bodies (reply_id, workspace_id, subject, body_text) values ($1, $2, null, $3)", [replyId, ctx.ws, text]);
      await tx.query(
        `update sequence_steps st set status = 'cancelled', cancel_reason = $3
          where st.workspace_id = $1 and st.status = any($4::text[])
            and st.sequence_id in (select q.id from sequences q where q.account_id = $2)`,
        [ctx.ws, item.accountId, optOut ? "opt_out" : "reply", UNSENT],
      );
      return { replyId, optOut };
    },
  });
  if (r.ok && optOut && email) {
    try {
      await suppressTarget(db, ctx.ws, { email }, "reply_opt_out");
    } catch (e) {
      // BP-11 not wired yet: the steps are already cancelled, so nothing more goes to this person.
      if (!(e instanceof NotBuiltError)) throw e;
    }
  }
  return r;
}

async function ownerSettingsId(db: Pick<PgClient, "query">, ws: string): Promise<string | null> {
  return (await linkedinSettings(db, ws)).settingsId;
}

/** LI.assist.enable, accept: only with the box ticked; stores the time and the notice version. */
export async function acceptAssistNotice(db: Db, ctx: ActionContext, i: { understood: boolean; idempotencyId: string; nowMs: number }): Promise<LiResult> {
  return runAction<null>(db, ctx, {
    name: "linkedin.assist.accept",
    idempotencyId: i.idempotencyId,
    input: i,
    validate: (x) => ((x as { understood?: unknown }).understood === true ? true : "Tick “I understand the risk to my LinkedIn account.” first."),
    run: async (tx) => {
      const id = await ownerSettingsId(tx, ctx.ws);
      await tx.query("update user_settings set li_notice_accepted_at = to_timestamp($2), li_notice_version = $3 where id = $1", [id, ts(i.nowMs), NOTICE_VERSION]);
      return null;
    },
  });
}

/** LI.assist.enable, "Keep it off": changes nothing. */
export async function declineAssistNotice(_db: Db, ctx: ActionContext, _i: { idempotencyId: string; nowMs: number }): Promise<LiResult> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the workspace Owner can do that." };
  return { ok: true, applied: false, data: null };
}

/** LI.cap.set: the LinkedIn daily limit, a whole number 0–30. */
export async function setLinkedInDailyCap(db: Db, ctx: ActionContext, i: { cap: number; idempotencyId: string }): Promise<LiResult> {
  return runAction<null>(db, ctx, {
    name: "linkedin.cap.set",
    idempotencyId: i.idempotencyId,
    input: i,
    validate: (x) => {
      const c = (x as { cap?: unknown }).cap;
      return typeof c === "number" && Number.isInteger(c) && c >= 0 && c <= MAX_DAILY_CAP ? true : `Choose a whole number between 0 and ${MAX_DAILY_CAP}.`;
    },
    run: async (tx) => {
      const id = await ownerSettingsId(tx, ctx.ws);
      await tx.query("update user_settings set li_daily_cap = $2 where id = $1", [id, i.cap]);
      return null;
    },
  });
}

/** LI.assist.paste: the extension's "pasted" report. Refused unless the notice was accepted, the
 * day's count is under the cap and canCopy still holds; logs `pasted` (method extension, the
 * extension version, consent and the new daily count) and moves the step to pasted. */
export async function recordExtensionPaste(
  db: Db,
  ctx: ActionContext,
  i: { stepId: string; extensionVersion: string; idempotencyId: string; nowMs: number },
): Promise<LiResult> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the workspace Owner can do that." };
  if (typeof i.extensionVersion !== "string" || !/^[0-9][0-9.]{0,30}$/.test(i.extensionVersion)) return { ok: false, code: "invalid", message: "Unknown extension version." };
  const settings = await linkedinSettings(db, ctx.ws);
  if (!settings.noticeAcceptedAt || !settings.noticeVersion) return refused("Assisted paste is off. Use Copy message and open LinkedIn.");
  const count = await pasteCountToday(db, ctx.ws, dayStartOf(i.nowMs));
  if (count >= settings.cap) return refused(`You've reached today's limit of ${settings.cap} assisted pastes. Copy and open still works.`);
  const item = await linkedinItem(db, ctx.ws, i.stepId);
  if (!item || !["approved", "to_paste"].includes(item.status)) return notFound;
  if (!item.verdict.ok) return refused(item.verdict.message);
  const hash = await messageHash(item.message);
  return runAction<null>(db, ctx, {
    name: "linkedin.assist.paste",
    idempotencyId: i.idempotencyId,
    subject: i.stepId,
    input: i,
    run: async (tx) => {
      await logAction(tx, {
        ws: ctx.ws,
        stepId: i.stepId,
        personId: item.personId,
        hash,
        action: "pasted",
        method: "extension",
        nowMs: i.nowMs,
        extensionVersion: i.extensionVersion,
        dailyCount: count + 1,
        consentVersion: settings.noticeVersion,
        consentAt: settings.noticeAcceptedAt,
      });
      await tx.query("update sequence_steps set status = 'pasted' where id = $1 and status in ('approved','to_paste')", [i.stepId]);
      return null;
    },
  });
}
