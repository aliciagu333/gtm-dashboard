/**
 * The review gate (BP-06; AGENTS §0 rule 8, DATA_MODEL §4). An account enters the Owner's review
 * (queued -> awaiting_owner) only with a sourced Why them and Why now, at least one verified
 * contact (valid with a role tie-in card, or founder_confirmed, AI-43) and no expired met
 * criterion left un-re-tiered. The database guard enforces it (account_review_gaps(), migration
 * 0016); this module reads the same gaps and makes the move through the action wrapper.
 */
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export type ReviewGap = "why_them" | "why_now" | "email" | "stale_criterion" | "sequence" | "disconfirm";

export const GAP_WORDS: Record<ReviewGap, string> = {
  why_them: "We couldn't confirm why this company fits yet.",
  why_now: "We couldn't confirm why now yet.",
  email: "No contact has a verified email yet.",
  stale_criterion: "Some evidence is out of date and needs a fresh check.",
  sequence: "The sequence isn't ready yet: every step needs to pass its checks.",
  // BP-25 (D583): What argues against, or None found.
  disconfirm: "One more answer needed: what argues against this account, or None found.",
};

/** The gap codes keeping this account out of review (empty when it may enter). */
export async function reviewGateGaps(db: Db, accountId: string): Promise<ReviewGap[]> {
  const r = await db.query<{ gaps: ReviewGap[] }>("select account_review_gaps($1) as gaps", [accountId]);
  return r.rows[0]?.gaps ?? [];
}

/** Move a queued account into the Owner's review, or say plainly what is missing. */
export async function markReadyForReview(
  db: Db,
  ctx: ActionContext,
  args: { accountId: string; idempotencyId: string },
): Promise<ActionResult<{ accountId: string }>> {
  const gaps = await reviewGateGaps(db, args.accountId);
  if (gaps.length > 0) return { ok: false, code: "invalid", message: gaps.map((g) => GAP_WORDS[g]).join(" ") };
  return runAction(db, ctx, {
    name: "account.ready_for_review",
    idempotencyId: args.idempotencyId,
    subject: `account:${args.accountId}`,
    run: async (tx) => {
      const r = await tx.query("update accounts set status = 'awaiting_owner' where id = $1 and workspace_id = $2 and status = 'queued' returning id", [
        args.accountId,
        ctx.ws,
      ]);
      if (r.rows.length === 0) throw new Error("only a queued account can go to review");
      return { accountId: args.accountId };
    },
  });
}
