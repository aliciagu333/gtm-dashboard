/**
 * Invites (BP-32 step 3, DB-80, DB-65, UI-91). An invite is one Drive permission (Drive sends its own
 * share notification, never Gmail, D116) plus one pending membership keyed by the normalised email, so a
 * second press finds it. Only the invited Google account can accept, and only within 7 × 24 h of
 * Drive's own created time (a fixed number of milliseconds, the same across a DST change).
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { auditAppend } from "@/lib/db/audit";
import { newId, normEmail, rolesFor, validEmail } from "./roles";

export const INVITE_TTL_MS = 168 * 3_600_000;
export const inviteExpiresAt = (driveCreatedTimeMs: number) => driveCreatedTimeMs + INVITE_TTL_MS;
export const RECALL_NOTE = "Data you share can't be recalled from their device.";

export type InviteRole = "admin" | "member" | "viewer";

export async function inviteMember(
  db: Db,
  ctx: ActionContext,
  o: { email: string; role: string; driveCreatedTimeMs: number },
): Promise<ActionResult<{ inviteId: string; expiresAtMs: number }>> {
  const email = normEmail(o.email);
  if (!["admin", "member", "viewer"].includes(o.role)) {
    return { ok: false, code: "forbidden", message: "The Owner seat can't be given by invite. The Owner hands it off themselves." };
  }
  const existing = await db.query<{ status: string }>(
    "select status from memberships where workspace_id = $1 and invite_email = $2 and status <> 'removed'",
    [ctx.ws, email],
  );
  if (existing.rows[0]) {
    return { ok: false, code: "invalid", message: existing.rows[0].status === "pending" ? "Already invited — the invite is still waiting." : "Already a member of this workspace." };
  }
  const expiresAtMs = inviteExpiresAt(o.driveCreatedTimeMs);
  return runAction(db, ctx, {
    name: "member.invite",
    idempotencyId: `member.invite:${newId()}`,
    input: email,
    allowRoles: rolesFor("member.invite"),
    validate: (v) => (validEmail(String(v)) ? true : "Enter their Google email, like name@company.com."),
    subject: "membership",
    run: async (tx) => {
      const r = await tx.query<{ id: string }>(
        `insert into memberships (workspace_id, role, status, invite_email, invite_expires_at, invite_sent_count, invite_last_sent_at)
         values ($1, $2, 'pending', $3, to_timestamp($4 / 1000.0), 1, to_timestamp($5 / 1000.0)) returning id`,
        [ctx.ws, o.role, email, expiresAtMs, o.driveCreatedTimeMs],
      );
      return { inviteId: r.rows[0].id, expiresAtMs };
    },
  });
}

export async function acceptInvite(db: Db, o: { inviteId: string; signedInEmail: string; nowMs: number }): Promise<{ ok: boolean; message?: string }> {
  return db.raw.transaction(async (tx) => {
    const r = await tx.query<{ workspace_id: string; invite_email: string; exp: number | string | null; status: string }>(
      "select workspace_id, invite_email, (extract(epoch from invite_expires_at) * 1000)::bigint as exp, status from memberships where id = $1",
      [o.inviteId],
    );
    const m = r.rows[0];
    if (!m || m.status !== "pending") return { ok: false, message: "This invite is no longer open." };
    if (m.invite_email !== normEmail(o.signedInEmail)) return { ok: false, message: "This invite is for a different Google account." };
    if (m.exp === null || o.nowMs > Number(m.exp)) return { ok: false, message: "This invite has expired. Ask for a new one." };
    await tx.query("update memberships set status = 'active', user_id = coalesce(user_id, gen_random_uuid()), last_used_at = to_timestamp($2 / 1000.0) where id = $1", [o.inviteId, o.nowMs]);
    await auditAppend(tx, { ws: m.workspace_id, actorKind: "user", actorId: null, action: "member.invite.accept", subject: "membership" });
    return { ok: true };
  });
}
