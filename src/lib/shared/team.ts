/**
 * Team screens' data and actions on this device (BP-32 steps 2, 3, 5, 6, 7). Every write goes through
 * the action wrapper with roles read from the one permissions map, so a direct call is refused exactly
 * where the screen greys or hides the control (UI-09, UI-49). The Owner row can never be edited or
 * removed by anyone; send approval can never be delegated (the database refuses it too).
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { HANDOFF_TTL_MS } from "./folder";
import { newId, rolesFor } from "./roles";
import type { SharingLevel } from "./sharing";

export const APPROVER_SETTING = "approver_choice";

export interface TeamMemberView {
  id: string;
  userId: string | null;
  label: string;
  role: "owner" | "admin" | "member" | "viewer";
  status: "pending" | "active" | "removed";
  canReadKits: boolean;
  sharingLevel: SharingLevel;
  delegations: string[];
}
export interface TeamView {
  members: TeamMemberView[];
  redaction: boolean;
  handoff: { toLabel: string; expiresAtMs: number } | null;
}

export async function approverChosen(db: Db): Promise<boolean> {
  const r = await db.query("select 1 from settings_local where name = $1", [APPROVER_SETTING]);
  return r.rows.length > 0;
}

export async function recordApproverChoice(db: Db, ctx: ActionContext, choice: "me" | "someone_else"): Promise<ActionResult<null>> {
  return runAction(db, ctx, {
    name: "setup.approver.choice",
    idempotencyId: `setup.approver.choice:${ctx.ws}:${choice}`,
    allowRoles: ["owner", "admin"],
    subject: choice,
    run: async (tx) => {
      await tx.query(
        "insert into settings_local (name, value) values ($1, $2::jsonb) on conflict (name) do update set value = excluded.value",
        [APPROVER_SETTING, JSON.stringify(choice)],
      );
      return null;
    },
  });
}

export async function loadTeam(db: Db, ws: string, nowMs: number): Promise<TeamView> {
  const m = await db.query<{
    id: string;
    user_id: string | null;
    label: string | null;
    role: TeamMemberView["role"];
    status: TeamMemberView["status"];
    can_read_kits: boolean;
    sharing_level: SharingLevel;
  }>(
    `select id, user_id::text, coalesce(invite_email, display_name) as label, role, status, can_read_kits, sharing_level
       from memberships where workspace_id = $1 and status <> 'removed'
      order by case role when 'owner' then 0 when 'admin' then 1 when 'member' then 2 else 3 end, created_at, id`,
    [ws],
  );
  const d = await db.query<{ grantee: string; action: string }>("select grantee::text, action from owner_delegations where workspace_id = $1", [ws]);
  const w = await db.query<{ r: boolean }>("select viewer_redaction as r from workspaces where id = $1", [ws]);
  const h = await db.query<{ label: string | null; exp: number | string }>(
    `select coalesce(m.invite_email, m.display_name) as label, (extract(epoch from h.expires_at) * 1000)::bigint as exp
       from owner_handoffs h join memberships m on m.id = h.to_membership
      where h.workspace_id = $1 and h.status = 'pending' and h.expires_at > to_timestamp($2 / 1000.0)`,
    [ws, nowMs],
  );
  return {
    members: m.rows.map((r) => ({
      id: r.id,
      userId: r.user_id,
      label: r.label ?? "You",
      role: r.role,
      status: r.status,
      canReadKits: r.can_read_kits,
      sharingLevel: r.sharing_level,
      delegations: d.rows.filter((x) => x.grantee === r.id).map((x) => x.action),
    })),
    redaction: w.rows[0]?.r ?? true,
    handoff: h.rows[0] ? { toLabel: h.rows[0].label ?? "the new Owner", expiresAtMs: Number(h.rows[0].exp) } : null,
  };
}

async function notOwnerRow(tx: { query: Db["raw"]["query"] }, id: string, ws: string) {
  const r = await tx.query<{ role: string }>("select role from memberships where id = $1 and workspace_id = $2", [id, ws]);
  if (!r.rows[0]) throw new Error("no such member");
  if (r.rows[0].role === "owner") throw new Error("the Owner row cannot be changed here");
}

export async function setMemberRole(db: Db, ctx: ActionContext, o: { membershipId: string; role: "admin" | "member" | "viewer" }) {
  return runAction(db, ctx, {
    name: "member.role",
    idempotencyId: `member.role:${newId()}`,
    allowRoles: rolesFor("member.role"),
    validate: () => (["admin", "member", "viewer"].includes(o.role) ? true : "Pick Admin, Member or Viewer."),
    subject: o.membershipId,
    run: async (tx) => {
      await notOwnerRow(tx, o.membershipId, ctx.ws);
      await tx.query("update memberships set role = $2 where id = $1", [o.membershipId, o.role]);
      if (o.role !== "admin") await tx.query("delete from owner_delegations where grantee = $1", [o.membershipId]);
      return null;
    },
  });
}

export async function removeMembership(db: Db, ctx: ActionContext, o: { membershipId: string }) {
  return runAction(db, ctx, {
    name: "member.remove",
    idempotencyId: `member.remove:${newId()}`,
    allowRoles: rolesFor("member.remove"),
    subject: o.membershipId,
    run: async (tx) => {
      await notOwnerRow(tx, o.membershipId, ctx.ws);
      await tx.query("update memberships set status = 'removed' where id = $1", [o.membershipId]);
      return null;
    },
  });
}

/** Undo within 10 s puts the row back as it was (pending invites stay pending). */
export async function undoRemoveMembership(db: Db, ctx: ActionContext, o: { membershipId: string; previous: "pending" | "active" }) {
  return runAction(db, ctx, {
    name: "member.remove.undo",
    idempotencyId: `member.remove.undo:${newId()}`,
    allowRoles: rolesFor("member.remove"),
    subject: o.membershipId,
    run: async (tx) => {
      await tx.query("update memberships set status = $2 where id = $1 and status = 'removed'", [o.membershipId, o.previous]);
      return null;
    },
  });
}

export async function setDelegation(db: Db, ctx: ActionContext, o: { membershipId: string; action: "keep_undo" | "proposals" | "unverified_ack"; on: boolean }) {
  return runAction(db, ctx, {
    name: o.on ? "owner.delegate.grant" : "owner.delegate.revoke",
    idempotencyId: `owner.delegate:${newId()}`,
    allowRoles: rolesFor("owner.delegate"),
    subject: `${o.membershipId}:${o.action}`,
    run: async (tx) => {
      const r = await tx.query<{ role: string }>("select role from memberships where id = $1 and workspace_id = $2", [o.membershipId, ctx.ws]);
      if (r.rows[0]?.role !== "admin") throw new Error("only an Admin can receive a delegation");
      if (o.on) {
        await tx.query("insert into owner_delegations (workspace_id, grantee, action) values ($1, $2, $3) on conflict do nothing", [ctx.ws, o.membershipId, o.action]);
      } else {
        await tx.query("delete from owner_delegations where grantee = $1 and action = $2", [o.membershipId, o.action]);
      }
      return null;
    },
  });
}

export async function setCanReadKits(db: Db, ctx: ActionContext, o: { membershipId: string; on: boolean }) {
  return runAction(db, ctx, {
    name: "member.kits",
    idempotencyId: `member.kits:${newId()}`,
    allowRoles: rolesFor("member.kits"),
    subject: o.membershipId,
    run: async (tx) => {
      await tx.query("update memberships set can_read_kits = $2 where id = $1 and role = 'viewer' and workspace_id = $3", [o.membershipId, o.on, ctx.ws]);
      return null;
    },
  });
}

export async function setRedaction(db: Db, ctx: ActionContext, o: { on: boolean }) {
  return runAction(db, ctx, {
    name: "workspace.redaction",
    idempotencyId: `workspace.redaction:${newId()}`,
    allowRoles: rolesFor("workspace.redaction"),
    subject: o.on ? "on" : "off",
    run: async (tx) => {
      await tx.query("update workspaces set viewer_redaction = $2 where id = $1", [ctx.ws, o.on]);
      return null;
    },
  });
}

export async function setSharingLevel(db: Db, ctx: ActionContext, o: { membershipId: string; level: SharingLevel }) {
  return runAction(db, ctx, {
    name: "member.sharing_level",
    idempotencyId: `member.sharing_level:${newId()}`,
    allowRoles: rolesFor("member.sharing_level"),
    validate: () => (["private", "subject_only", "shared"].includes(o.level) ? true : "Pick a sharing level."),
    subject: o.level,
    run: async (tx) => {
      // Each person sets only their own level.
      await tx.query("update memberships set sharing_level = $2 where id = $1 and workspace_id = $3", [o.membershipId, o.level, ctx.ws]);
      return null;
    },
  });
}

/** Offer the Owner seat to a named Admin; nothing changes until they accept within 7 days (F-S8-15b). */
export async function offerHandoff(db: Db, ctx: ActionContext, o: { toMembershipId: string; nowMs: number }) {
  return runAction(db, ctx, {
    name: "owner.handoff.offer",
    idempotencyId: `owner.handoff:${newId()}`,
    allowRoles: rolesFor("owner.handoff"),
    subject: o.toMembershipId,
    run: async (tx) => {
      const r = await tx.query<{ role: string; status: string }>("select role, status from memberships where id = $1 and workspace_id = $2", [o.toMembershipId, ctx.ws]);
      if (r.rows[0]?.role !== "admin" || r.rows[0].status !== "active") throw new Error("the Owner seat can only be handed to an active Admin");
      await tx.query("update owner_handoffs set status = 'cancelled' where workspace_id = $1 and status = 'pending'", [ctx.ws]);
      await tx.query(
        "insert into owner_handoffs (workspace_id, to_membership, offered_at, expires_at) values ($1, $2, to_timestamp($3 / 1000.0), to_timestamp($4 / 1000.0))",
        [ctx.ws, o.toMembershipId, o.nowMs, o.nowMs + HANDOFF_TTL_MS],
      );
      return null;
    },
  });
}

export async function saveCoachingNote(db: Db, ctx: ActionContext, o: { meetingId: string | null; note: string }) {
  return runAction(db, ctx, {
    name: "kit.coaching_note",
    idempotencyId: `kit.coaching_note:${newId()}`,
    allowRoles: rolesFor("kit.coaching_note"),
    validate: () => (o.note.trim().length > 0 && o.note.length <= 2000 ? true : "Write a note of up to 2,000 characters."),
    subject: o.meetingId ?? "kit",
    run: async (tx) => {
      await tx.query("insert into coaching_notes (workspace_id, meeting_id, note) values ($1, $2, $3)", [ctx.ws, o.meetingId, o.note.trim()]);
      return null;
    },
  });
}

export const ROLE_WORDS: Record<TeamMemberView["role"], string> = { owner: "Owner", admin: "Admin", member: "Member", viewer: "Viewer" };

/** The Owner's own seat when working alone (no shared folder yet). */
export async function ownerSeatContext(db: Db, ws: string): Promise<{ ctx: ActionContext; membershipId: string | null }> {
  const r = await db.query<{ id: string; user_id: string | null }>(
    "select id, user_id::text from memberships where workspace_id = $1 and role = 'owner' and status = 'active' limit 1",
    [ws],
  );
  const me = r.rows[0];
  if (!me) {
    // The Owner seat is pending ("Someone else approves"): the person here set up the workspace as Admin.
    const a = await db.query<{ id: string; user_id: string | null }>("select id, user_id::text from memberships where workspace_id = $1 and role = 'admin' and status = 'active' order by created_at limit 1", [ws]);
    return { ctx: { role: "admin", ws, actorId: a.rows[0]?.user_id ?? null }, membershipId: a.rows[0]?.id ?? null };
  }
  return { ctx: { role: "owner", ws, actorId: me.user_id }, membershipId: me.id };
}
