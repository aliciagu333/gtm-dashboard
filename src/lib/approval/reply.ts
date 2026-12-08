/**
 * approve_reply() (DATA_MODEL §5, GC-A1, GC-A3, GC-A6, D500): the only way a reply is approved.
 * One reply per call, never a list or a batch; Owner only, by a click or key, signed in with
 * Google; the stored draft is re-read and hashed inside the transaction and must equal what the
 * Owner saw ("Review again" otherwise, GC-A2). The database checks it all again: BP-09's
 * approval_gate() must run first in the same transaction, and a reply approval row is always
 * method single with no batch (constraint approvals_reply_single). Nothing is sent here: the
 * approved reply waits for the send gate (BP-12a) and the send path (BP-12b).
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext } from "../db/action";
import { draftContentHash, liveDraft, loadReply, notifyChanged } from "../replies/store";
import { theirTimeLabel, replyIsoOf as isoOf } from "../replies/cards";

export const REPLY_RULE_VERSION = "bp15-v1";

/** GC-A1: who is approving. The app passes the click and the Google session; jobs never can. */
export interface ReplyApprovalCtx extends ActionContext {
  actorKind?: "user" | "job" | "agent";
  gesture?: "click" | "key" | null;
  session?: { signedIn: boolean; email?: string } | null;
}

export type ReplyApprovalResult =
  | { ok: true; data: { approvalId: string; sendsAt: string; sendsAtLabel: string } | null }
  | { ok: false; code: "forbidden" | "invalid" | "changed" | "not_ready"; message: string };

class Refusal extends Error {
  constructor(
    readonly code: "changed" | "not_ready" | "forbidden",
    message: string,
  ) {
    super(message);
  }
}

const ZONES: Record<string, string> = { us: "America/New_York", uk: "Europe/London", eu: "Europe/Berlin", ca: "America/Toronto" };
export const replyZoneForRegion = (region: string | null): string => ZONES[(region ?? "").toLowerCase()] ?? "America/New_York";

function localParts(ms: number, zone: string): { dow: string; hour: number; minute: number } {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: zone, weekday: "short", hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(ms);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { dow: g("weekday"), hour: Number(g("hour")), minute: Number(g("minute")) };
}

/** A reply goes out in their working hours (9-17, Mon-Fri, their zone): soon if now is inside,
 * else at the next 9 am their time. */
export function nextReplySendMs(nowMs: number, zone: string): number {
  const step = 15 * 60_000;
  const first = Math.ceil((nowMs + 5 * 60_000) / step) * step;
  for (let t = first; t < first + 5 * 24 * 3_600_000; t += step) {
    const { dow, hour, minute } = localParts(t, zone);
    if (dow === "Sat" || dow === "Sun") continue;
    if (t === first && hour >= 9 && hour < 17) return t;
    if (hour === 9 && minute === 0) return t;
  }
  return first;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function approveReply(db: Db, ctx: ReplyApprovalCtx, input: { replyId: string; contentHash: string; nowMs: number }): Promise<ReplyApprovalResult> {
  // GC-A3: exactly one reply per call; a list, a batch or anything else is refused.
  const x = input as unknown as Record<string, unknown>;
  if (typeof x.replyId !== "string" || !UUID.test(x.replyId) || typeof x.contentHash !== "string" || "replyIds" in x || "batchId" in x) {
    return { ok: false, code: "invalid", message: "Replies are approved one at a time." };
  }
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "Only the workspace Owner approves replies." };
  const actorKind = ctx.actorKind ?? "user";
  if (actorKind !== "user" || (ctx.gesture !== "click" && ctx.gesture !== "key") || !ctx.session?.signedIn) {
    return { ok: false, code: "forbidden", message: "Approving needs your click while signed in with Google." };
  }
  try {
    const res = await runAction(db, ctx, {
      name: "reply.approve",
      idempotencyId: `reply.approve:${input.replyId}:${input.contentHash}`,
      input,
      subject: input.replyId,
      run: async (tx) => {
        const r = await loadReply(tx, input.replyId);
        if (!r || r.status !== "waiting_owner") throw new Refusal("not_ready", "This reply isn't waiting for approval any more.");
        const d = await liveDraft(tx, input.replyId);
        if (!d || !d.body.trim()) throw new Refusal("not_ready", "There is no reply to approve yet. Write one first.");
        if (d.status === "held") throw new Refusal("not_ready", "This draft was held by the checker. Edit it before approving.");
        if (d.status !== "draft") throw new Refusal("changed", "Review again");
        const hash = await draftContentHash(d, r.id);
        if (hash !== input.contentHash) throw new Refusal("changed", "Review again");
        // GC-A6: the database's own Owner gate, then the single approval row.
        await tx.query("select approval_gate($1::uuid, $2, $3, $4, $5)", [ctx.ws, actorKind, ctx.gesture, !!ctx.session?.signedIn, ctx.role]);
        const a = await tx.query<{ id: string }>(
          `insert into approvals (workspace_id, subject_type, subject_id, subject_version, approver_id, method, bulk_batch_id, content_hash, rule_version)
           values ($1, 'reply', $2, $3, $4, 'single', null, $5, $6) returning id`,
          [ctx.ws, d.id, d.version, ctx.actorId ?? null, hash, REPLY_RULE_VERSION],
        );
        await tx.query("update reply_drafts set status = 'approved', approved_at = to_timestamp($2::double precision / 1000) where id = $1", [d.id, input.nowMs]);
        await tx.query("update replies set status = 'approved' where id = $1", [r.id]);
        const zone = replyZoneForRegion(r.region);
        const sendsAt = isoOf(nextReplySendMs(input.nowMs, zone));
        return { approvalId: a.rows[0].id, sendsAt, sendsAtLabel: theirTimeLabel(sendsAt, zone) };
      },
    });
    notifyChanged(["approvals", "reply_drafts", "replies"], [input.replyId]);
    if (!res.ok) return { ok: false, code: res.code === "forbidden" ? "forbidden" : "invalid", message: res.message };
    return { ok: true, data: res.data };
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, code: e.code, message: e.message };
    throw e;
  }
}
