/**
 * "Who approves sends? Me / Someone else" (BP-32 step 2, F-S1-02, UI-91, DB-81). Someone else makes one
 * pending Owner seat with an invite; the person setting up becomes an Admin. Nothing can send until that
 * Owner signs in on their own device with the invited Google account. Exactly one Owner seat per
 * workspace, pending ones included, is enforced by the database (memberships_one_owner).
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { auditAppend } from "@/lib/db/audit";
import { newId, normEmail, validEmail } from "./roles";
import { recordApproverChoice } from "./team";

export type ApproverChoice = { choice: "me" } | { choice: "someone_else"; email: string; nowMs: number };

export async function chooseApprover(db: Db, ctx: ActionContext, args: ApproverChoice): Promise<ActionResult<{ state: "active" | "pending" }>> {
  if (args.choice === "me") {
    const r = await recordApproverChoice(db, ctx, "me");
    return r.ok ? { ok: true, applied: r.applied, data: { state: "active" } } : r;
  }
  const email = normEmail(args.email);
  return runAction(db, ctx, {
    name: "setup.approver",
    idempotencyId: `setup.approver:${ctx.ws}:${newId()}`,
    input: email,
    allowRoles: ["owner"],
    validate: (v) => (validEmail(String(v)) ? true : "Enter their Google email, like name@company.com."),
    subject: "owner_seat",
    run: async (tx) => {
      const pending = await tx.query<{ id: string; invite_email: string | null }>("select id, invite_email from memberships where workspace_id = $1 and role = 'owner' and status = 'pending'", [ctx.ws]);
      if (pending.rows[0]) {
        if (pending.rows[0].invite_email === email) return { state: "pending" as const }; // a second press
        await tx.query("update memberships set invite_email = $2, invite_sent_count = invite_sent_count + 1, invite_last_sent_at = to_timestamp($3 / 1000.0) where id = $1", [pending.rows[0].id, email, args.nowMs]);
        return { state: "pending" as const };
      }
      await tx.query("update workspaces set approver_choice = 'someone_else' where id = $1", [ctx.ws]);
      // The person setting up stays on as an Admin; the seat they leave becomes the pending Owner's.
      await tx.query("update memberships set role = 'admin' where workspace_id = $1 and role = 'owner' and status = 'active'", [ctx.ws]);
      await tx.query(
        "insert into memberships (workspace_id, role, status, invite_email, invite_sent_count, invite_last_sent_at) values ($1, 'owner', 'pending', $2, 1, to_timestamp($3 / 1000.0))",
        [ctx.ws, email, args.nowMs],
      );
      return { state: "pending" as const };
    },
  });
}

export async function ownerSeat(db: Db, ws: string): Promise<{ state: "active" | "pending" | "none"; email: string | null }> {
  const r = await db.query<{ status: string; invite_email: string | null }>(
    "select status, invite_email from memberships where workspace_id = $1 and role = 'owner' and status <> 'removed' limit 1",
    [ws],
  );
  const row = r.rows[0];
  if (!row) return { state: "none", email: null };
  return { state: row.status === "active" ? "active" : "pending", email: row.invite_email };
}

/** Invariant (2): no send while the Owner seat is pending. The send gate asks this first. */
export async function sendBlockedByOwnerSeat(db: Db, ws: string): Promise<boolean> {
  return (await ownerSeat(db, ws)).state !== "active";
}

export async function activatePendingOwner(db: Db, o: { ws: string; signedInEmail: string; deviceId: string; nowMs: number }): Promise<{ ok: boolean; message?: string }> {
  const email = normEmail(o.signedInEmail);
  return db.raw.transaction(async (tx) => {
    const r = await tx.query<{ id: string; invite_email: string }>(
      "select id, invite_email from memberships where workspace_id = $1 and role = 'owner' and status = 'pending'",
      [o.ws],
    );
    const seat = r.rows[0];
    if (!seat) return { ok: false, message: "There is no Owner seat waiting." };
    if (seat.invite_email !== email) return { ok: false, message: "Sign in with the Google account the invite was sent to." };
    await tx.query(
      "update memberships set status = 'active', user_id = coalesce(user_id, gen_random_uuid()), device_id = $2, last_used_at = to_timestamp($3 / 1000.0) where id = $1",
      [seat.id, o.deviceId, o.nowMs],
    );
    await auditAppend(tx, { ws: o.ws, actorKind: "user", actorId: null, action: "owner.seat.activate", subject: "owner_seat" });
    return { ok: true };
  });
}
