/**
 * The Owner's reply-card actions, each through the one action wrapper with one audit row
 * (BR-3; v1 one founder per workspace, D118, so every control is the Owner's):
 *  REPLY.ai.toggle "Sort replies with AI" (off by default; on only after the data notice),
 *  REPLY.edit (a new body version; any approval of the old text is voided, GC-A2),
 *  REPLY.dont "Don't reply" (with Undo), REPLY.intent.change (the draft is rewritten for the new
 *  intent; a change may add a suppression, never remove one; leaving an opt-out is refused).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { REPLY_INTENT, type ReplyIntent } from "../contracts/enums";
import type { CallModelDeps } from "../ai/client";
import type { Suppressor } from "../contracts/suppression";
import { AI_SORTING_SETTING, hasTable, liveDraft, loadReply, notifyChanged } from "./store";
import { draftReply } from "./drafter";
import { bookingUrlForDraft } from "./booking";
import { isOptOutIntent } from "./triage";

const refused = (message: string): { ok: false; code: "invalid"; message: string } => ({ ok: false, code: "invalid", message });
const isOwner = (ctx: ActionContext) => ctx.role === "owner";

/** A refusal thrown inside an action (the transaction rolled back) becomes a plain result. */
export class ReplyRefusal extends Error {}
async function settle<T>(p: Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof ReplyRefusal) return refused(e.message);
    throw e;
  }
}

export const AI_NOTICE =
  "When this is on, the full reply text from each person who answers is sent to Claude with your own AI key to sort it and suggest an answer. Opt-outs are still handled by code first. You can turn it off any time.";

export function setAiSorting(db: Db, ctx: ActionContext, input: { on: boolean; noticeSeen: boolean }): Promise<ActionResult<{ on: boolean }>> {
  return runAction(db, ctx, {
    name: "reply.ai_sorting",
    idempotencyId: `reply.ai_sorting:${input.on}:${crypto.randomUUID()}`,
    input,
    validate: (i) => {
      const x = i as { on?: unknown; noticeSeen?: unknown };
      if (typeof x.on !== "boolean") return "Choose on or off.";
      if (x.on && x.noticeSeen !== true) return "Read the note about reply text first.";
      return true;
    },
    run: async (tx) => {
      await tx.query(
        "insert into settings_local (name, value) values ($1, to_jsonb($2::boolean)) on conflict (name) do update set value = excluded.value, updated_at = now()",
        [AI_SORTING_SETTING, input.on],
      );
      return { on: input.on };
    },
  });
}

/** Void a live approval of this reply draft (GC-A2): the only allowed change to an approval. */
async function voidApproval(tx: Pick<PgClient, "query">, draftId: string, reason: string): Promise<void> {
  if (!(await hasTable(tx, "approvals"))) return;
  await tx.query("update approvals set undone_at = now(), void_reason = $2 where subject_type = 'reply' and subject_id = $1 and undone_at is null", [draftId, reason]);
}

export function editReplyDraft(db: Db, ctx: ActionContext, input: { replyId: string; body: string }): Promise<ActionResult<{ draftId: string; version: number }>> {
  return settle(runAction(db, ctx, {
    name: "reply.edit",
    idempotencyId: `reply.edit:${input.replyId}:${crypto.randomUUID()}`,
    input,
    subject: input.replyId,
    validate: (i) => {
      const x = i as { replyId?: unknown; body?: unknown };
      if (typeof x.replyId !== "string") return "No reply was named.";
      if (typeof x.body !== "string" || !x.body.trim()) return "Write the reply first.";
      if (x.body.length > 5_000) return "Keep the reply under 5,000 characters.";
      return true;
    },
    run: async (tx) => {
      const r = await loadReply(tx, input.replyId);
      if (!r || !["needs_owner", "waiting_owner", "approved"].includes(r.status)) throw new ReplyRefusal("This reply can't be edited now.");
      let d = await liveDraft(tx, input.replyId);
      if (!d) {
        const ins = await tx.query<{ id: string }>(
          "insert into reply_drafts (workspace_id, reply_id, intent, action, decision, version, status, review) values ($1, $2, $3, 'answer', 'Your own reply', 1, 'draft', 'ok') returning id",
          [r.ws, r.id, r.intent],
        );
        d = { id: ins.rows[0].id, version: 0, status: "draft", decision: null, action: null, review: "ok", reviewNotes: [], body: "" };
      } else {
        await voidApproval(tx, d.id, "edited");
      }
      const version = d.version + 1;
      await tx.query("update reply_drafts set version = $2, status = 'draft', review = 'ok', approved_at = null where id = $1", [d.id, version]);
      await tx.query("insert into message_bodies (workspace_id, reply_draft_id, version, subject, body, author) values ($1, $2, $3, '', $4, 'founder')", [r.ws, d.id, version, input.body]);
      await tx.query("update replies set status = 'waiting_owner' where id = $1 and status in ('needs_owner','approved')", [r.id]);
      return { draftId: d.id, version };
    },
  })).finally(() => notifyChanged(["reply_drafts", "message_bodies"], [input.replyId]));
}

export function dontReply(db: Db, ctx: ActionContext, input: { replyId: string }): Promise<ActionResult<{ was: string }>> {
  return settle(runAction(db, ctx, {
    name: "reply.dont",
    idempotencyId: `reply.dont:${input.replyId}:${crypto.randomUUID()}`,
    input,
    subject: input.replyId,
    validate: (i) => (typeof (i as { replyId?: unknown }).replyId === "string" ? true : "No reply was named."),
    run: async (tx) => {
      const r = await loadReply(tx, input.replyId);
      if (!r || !["needs_owner", "waiting_owner", "approved"].includes(r.status)) throw new ReplyRefusal("This reply is already closed.");
      const d = await liveDraft(tx, input.replyId);
      if (d) {
        await voidApproval(tx, d.id, "dont_reply");
        await tx.query("update reply_drafts set status = 'dont_reply' where id = $1", [d.id]);
      }
      await tx.query("update replies set status = 'dont_reply' where id = $1", [r.id]);
      return { was: r.status };
    },
  })).finally(() => notifyChanged(["replies"], [input.replyId]));
}

/** Undo for "Don't reply": the card comes back as it was (an approval stays voided). */
export function undoDontReply(db: Db, ctx: ActionContext, input: { replyId: string }): Promise<ActionResult<null>> {
  return runAction(db, ctx, {
    name: "reply.dont_undo",
    idempotencyId: `reply.dont_undo:${input.replyId}:${crypto.randomUUID()}`,
    input,
    subject: input.replyId,
    validate: (i) => (typeof (i as { replyId?: unknown }).replyId === "string" ? true : "No reply was named."),
    run: async (tx) => {
      const d = await tx.query<{ id: string }>(
        "select id from reply_drafts where reply_id = $1 and status = 'dont_reply' order by updated_at desc limit 1",
        [input.replyId],
      );
      if (d.rows[0]) await tx.query("update reply_drafts set status = 'draft' where id = $1", [d.rows[0].id]);
      await tx.query("update replies set status = $2 where id = $1 and status = 'dont_reply'", [input.replyId, d.rows[0] ? "waiting_owner" : "needs_owner"]);
      return null;
    },
  }).finally(() => notifyChanged(["replies"], [input.replyId]));
}

export interface ChangeIntentDeps {
  ai: CallModelDeps;
  suppressor: Suppressor;
  bookingUrl: string | null;
}

export async function changeIntent(
  db: Db,
  ctx: ActionContext,
  input: { replyId: string; intent: ReplyIntent },
  deps: ChangeIntentDeps,
): Promise<ActionResult<{ intent: ReplyIntent; draftId: string | null }>> {
  if (!isOwner(ctx)) return { ok: false, code: "forbidden", message: "You don't have permission to do that." };
  if (!(REPLY_INTENT as readonly string[]).includes(input.intent)) return refused("Pick one of the listed meanings.");
  const r = await loadReply(db, input.replyId);
  if (!r) return refused("This reply no longer exists.");
  if (isOptOutIntent(r.intent) && !isOptOutIntent(input.intent)) {
    return refused("They asked not to be contacted, so this can't be changed. An opt-out is never undone.");
  }
  const toOptOut = isOptOutIntent(input.intent);
  if (toOptOut) {
    // Suppress first: a re-label may add a suppression, never remove one.
    const emails = new Set([r.from, r.personEmail].filter((e): e is string => !!e).map((e) => (/<([^>]+)>/.exec(e)?.[1] ?? e).trim().toLowerCase()));
    try {
      for (const email of emails) await deps.suppressor.suppress(r.ws, { email }, input.intent === "unsubscribe" ? "reply_opt_out" : "not_interested");
    } catch {
      return refused("We couldn't add them to your do-not-contact list just now. Try again in a minute.");
    }
  }
  const draft = !toOptOut
    ? await draftReply({ intent: input.intent, fields: { return_date: null, referred_name: null, question_summary: null, injection_suspected: false }, lastSent: null, cards: [], bookingUrl: await bookingUrlForDraft(db, { ws: r.ws, personId: r.personId, intent: input.intent, given: deps.bookingUrl }) }, { ai: deps.ai })
    : null;
  const bodies = await hasTable(db, "message_bodies");
  const res = await runAction(db, ctx, {
    name: "reply.intent",
    idempotencyId: `reply.intent:${input.replyId}:${input.intent}:${crypto.randomUUID()}`,
    input,
    subject: input.replyId,
    run: async (tx) => {
      const old = await liveDraft(tx, input.replyId);
      if (old) {
        await voidApproval(tx, old.id, "intent_changed");
        await tx.query("update reply_drafts set status = 'superseded' where id = $1", [old.id]);
      }
      let draftId: string | null = null;
      if (draft?.status === "drafted") {
        const d = await tx.query<{ id: string }>(
          "insert into reply_drafts (workspace_id, reply_id, intent, action, decision, version, status, review, review_notes, claim_ids) values ($1, $2, $3, $4, $5, 1, $6, $7, $8::jsonb, $9) returning id",
          [r.ws, r.id, input.intent, draft.action, draft.decision.slice(0, 300), draft.review === "ok" ? "draft" : "held", draft.review, JSON.stringify(draft.reviewNotes), draft.claimIds],
        );
        draftId = d.rows[0].id;
        if (bodies) await tx.query("insert into message_bodies (workspace_id, reply_draft_id, version, subject, body, author, claim_ids) values ($1, $2, 1, '', $3, 'agent', $4)", [r.ws, draftId, draft.body, draft.claimIds]);
      }
      const status = toOptOut ? "handled" : draftId ? "waiting_owner" : "needs_owner";
      await tx.query("update replies set intent = $2, intent_by = 'owner', status = $3 where id = $1", [r.id, input.intent, status]);
      // The re-label, with both labels, in the audit trail (labels only, never reply text).
      await tx.query("select audit_append($1, 'user', $2, 'reply.relabel', $3, $4::jsonb)", [ctx.ws, ctx.actorId ?? null, r.id, JSON.stringify({ from: r.intent, to: input.intent })]);
      return { intent: input.intent, draftId };
    },
  });
  notifyChanged(["replies", "reply_drafts"], [input.replyId]);
  return res;
}
