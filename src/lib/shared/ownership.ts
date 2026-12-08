/**
 * Account ownership and reassignment (BP-32 step 6, F-S8-07a, F-S8-07b). Reassigning moves the account,
 * its open tasks and its history, and replies route to the new owner. A Member's "own" rights follow the
 * assigned account owner.
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { newId, rolesFor } from "./roles";

export async function reassignAccounts(db: Db, ctx: ActionContext, o: { accountIds: string[]; toUserId: string }): Promise<ActionResult<{ moved: number }>> {
  return runAction(db, ctx, {
    name: "account.assign_owner",
    idempotencyId: `account.assign_owner:${newId()}`,
    input: o,
    allowRoles: rolesFor("account.assign_owner"),
    validate: () => (o.accountIds.length > 0 && o.accountIds.length <= 500 ? true : "Pick between 1 and 500 accounts."),
    subject: o.accountIds.join(",").slice(0, 200),
    run: async (tx) => {
      const member = await tx.query("select 1 from memberships where workspace_id = $1 and user_id = $2 and status = 'active' and role <> 'viewer'", [ctx.ws, o.toUserId]);
      if (!member.rows[0]) throw new Error("reassign target is not an active teammate");
      const r = await tx.query<{ id: string }>("update accounts set owner_user_id = $2 where id = any($1::uuid[]) and workspace_id = $3 returning id", [o.accountIds, o.toUserId, ctx.ws]);
      // Open tasks move with the account once the tasks table exists (BP-26).
      // BP-26's tasks belong to the account (no owner column), so they follow it already; an owner
      // column is updated only where one exists. A failed statement would abort the whole transaction.
      const tasks = await tx.query<{ t: number }>(
        "select count(*)::int as t from information_schema.columns where table_schema = 'public' and table_name = 'tasks' and column_name = 'owner_user_id'",
      );
      if (tasks.rows[0]?.t) {
        await tx.query("update tasks set owner_user_id = $2 where account_id = any($1::uuid[]) and status = 'open'", [o.accountIds, o.toUserId]);
      }
      return { moved: r.rows.length };
    },
  });
}

/** Who a reply on this account goes to: the account owner, else the workspace Owner. */
export async function replyRecipient(db: Db, accountId: string): Promise<string | null> {
  const r = await db.query<{ o: string | null }>(
    `select coalesce(a.owner_user_id::text, (select m.user_id::text from memberships m where m.workspace_id = a.workspace_id and m.role = 'owner' and m.status = 'active' limit 1)) as o
       from accounts a where a.id = $1`,
    [accountId],
  );
  return r.rows[0]?.o ?? null;
}
