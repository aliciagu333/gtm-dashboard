// BP-25 Follow (F-S2-15, D582): one row per account, timing "now" (in-app + browser while the app
// is open) or "digest" (BP-23's digest). Never an email.
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export type FollowTiming = "now" | "digest";

export async function followAccount(
  db: Db,
  ctx: ActionContext,
  input: { accountId: string; timing: FollowTiming; idempotencyId: string },
): Promise<ActionResult<null>> {
  return runAction(db, ctx, {
    name: "account.follow",
    idempotencyId: input.idempotencyId,
    subject: input.accountId,
    input: { timing: input.timing },
    validate: () => (input.timing === "now" || input.timing === "digest" ? true : "Pick now or in the digest."),
    run: async (tx) => {
      await tx.query(
        `insert into account_follows (workspace_id, account_id, timing)
           select workspace_id, id, $3 from accounts where id = $1 and workspace_id = $2
         on conflict (account_id) do update set timing = excluded.timing`,
        [input.accountId, ctx.ws, input.timing],
      );
      return null;
    },
  });
}

/** ACCT.unfollow: "Stop following". */
export async function stopFollowing(db: Db, ctx: ActionContext, input: { accountId: string; idempotencyId: string }): Promise<ActionResult<null>> {
  return runAction(db, ctx, {
    name: "account.unfollow",
    idempotencyId: input.idempotencyId,
    subject: input.accountId,
    run: async (tx) => {
      await tx.query("delete from account_follows where account_id = $1 and workspace_id = $2", [input.accountId, ctx.ws]);
      return null;
    },
  });
}

export async function followTiming(db: Db, accountId: string): Promise<FollowTiming | null> {
  const r = await db.query<{ timing: FollowTiming }>("select timing from account_follows where account_id = $1", [accountId]);
  return r.rows[0]?.timing ?? null;
}
