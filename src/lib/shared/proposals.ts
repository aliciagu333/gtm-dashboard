/**
 * Proposals to the Owner (BP-32 step 4, F-S3-11, F-S8-17). A Member or Admin prepares an account and
 * sends it to the Owner; it waits with its age, can be nudged once a day, and comes back with the
 * Owner's note. The Owner sees "Prepared by {name}" with a diff, and an item edited by someone else is
 * held from bulk approve (it must be approved on its own, UI-51).
 */
import type { Db } from "@/lib/db/open";
import { runAction, type ActionContext, type ActionResult } from "@/lib/db/action";
import { canDo } from "@/lib/permissions/map";
import { newId } from "./roles";

const DAY_MS = 86_400_000;

async function accountOwnerOfSequence(db: Db, sequenceId: string): Promise<string | null> {
  const r = await db.query<{ o: string | null }>(
    "select a.owner_user_id::text as o from sequences s join accounts a on a.id = s.account_id where s.id = $1",
    [sequenceId],
  );
  return r.rows[0]?.o ?? null;
}

export async function proposeForApproval(
  db: Db,
  ctx: ActionContext,
  o: { sequenceId: string; before: string; after: string; nowMs: number },
): Promise<ActionResult<{ requestId: string }>> {
  const owned = !!ctx.actorId && (await accountOwnerOfSequence(db, o.sequenceId)) === ctx.actorId;
  if (!canDo(ctx.role, "proposal.send", { owned, delegations: [] }).ok) {
    return { ok: false, code: "forbidden", message: "Only the account's owner can send it to the Owner." };
  }
  return runAction(db, ctx, {
    name: "proposal.send",
    idempotencyId: `proposal.send:${o.sequenceId}:${o.nowMs}`,
    allowRoles: [ctx.role],
    subject: o.sequenceId,
    run: async (tx) => {
      await tx.query("update owner_requests set status = 'withdrawn' where sequence_id = $1 and status in ('waiting','returned')", [o.sequenceId]);
      const r = await tx.query<{ id: string }>(
        "insert into owner_requests (workspace_id, sequence_id, prepared_by, before_text, after_text, created_at) values ($1, $2, $3, $4, $5, to_timestamp($6 / 1000.0)) returning id",
        [ctx.ws, o.sequenceId, ctx.actorId, o.before, o.after, o.nowMs],
      );
      return { requestId: r.rows[0].id };
    },
  });
}

interface ReqRow {
  sequence_id: string;
  status: string;
  owner_note: string | null;
  created: number | string;
  prepared_by: string;
  before_text: string;
  after_text: string;
}
const SELECT = `select sequence_id::text, status, owner_note, (extract(epoch from created_at) * 1000)::bigint as created, prepared_by::text, before_text, after_text from owner_requests`;

export async function listWaiting(db: Db, o: { ws: string; nowMs: number }) {
  const r = await db.query<ReqRow>(`${SELECT} where workspace_id = $1 and status in ('waiting','returned') order by created_at`, [o.ws]);
  return r.rows.map((x) => ({
    sequenceId: x.sequence_id,
    state: x.status as "waiting" | "returned",
    ageMs: o.nowMs - Number(x.created),
    preparedBy: x.prepared_by,
    ownerNote: x.owner_note,
  }));
}

/** A simple line diff: removed lines start with "- ", added with "+ ". */
export function lineDiff(before: string, after: string): string {
  const a = before.split("\n");
  const b = after.split("\n");
  const out: string[] = [];
  for (const l of a) if (!b.includes(l)) out.push(`- ${l}`);
  for (const l of b) if (!a.includes(l)) out.push(`+ ${l}`);
  return out.join("\n");
}

export async function getProposal(db: Db, o: { sequenceId: string }) {
  const r = await db.query<ReqRow>(`${SELECT} where sequence_id = $1 order by created_at desc limit 1`, [o.sequenceId]);
  const x = r.rows[0];
  if (!x) return null as never;
  const who = await db.query<{ n: string | null }>(
    "select coalesce(display_name, invite_email) as n from memberships where user_id = $1 limit 1",
    [x.prepared_by],
  );
  return {
    sequenceId: x.sequence_id,
    state: x.status,
    preparedByLabel: `Prepared by ${who.rows[0]?.n ?? "a teammate"}`,
    diff: lineDiff(x.before_text, x.after_text),
    ownerNote: x.owner_note,
  };
}

export async function nudge(db: Db, ctx: ActionContext, o: { sequenceId: string; nowMs: number }): Promise<ActionResult<null>> {
  const r = await db.query<{ id: string; last: number | string | null }>(
    "select id, (extract(epoch from last_nudged_at) * 1000)::bigint as last from owner_requests where sequence_id = $1 and status = 'waiting' and prepared_by = $2",
    [o.sequenceId, ctx.actorId],
  );
  const row = r.rows[0];
  if (!row) return { ok: false, code: "invalid", message: "Nothing is waiting for the Owner here." };
  if (row.last != null && o.nowMs - Number(row.last) < DAY_MS) return { ok: false, code: "invalid", message: "You can nudge once a day." };
  return runAction(db, ctx, {
    name: "proposal.nudge",
    idempotencyId: `proposal.nudge:${row.id}:${Math.floor(o.nowMs / DAY_MS)}`,
    allowRoles: ["admin", "member"],
    subject: o.sequenceId,
    run: async (tx) => {
      await tx.query("update owner_requests set last_nudged_at = to_timestamp($2 / 1000.0) where id = $1", [row.id, o.nowMs]);
      return null;
    },
  });
}

export async function returnProposal(db: Db, ctx: ActionContext, o: { sequenceId: string; note: string; nowMs: number }): Promise<ActionResult<null>> {
  return runAction(db, ctx, {
    name: "proposal.return",
    idempotencyId: `proposal.return:${o.sequenceId}:${o.nowMs}`,
    allowRoles: ["owner"],
    validate: () => (o.note.trim() ? true : "Add a short note so they know what to change."),
    subject: o.sequenceId,
    run: async (tx) => {
      await tx.query(
        "update owner_requests set status = 'returned', owner_note = $2, returned_at = to_timestamp($3 / 1000.0) where sequence_id = $1 and status = 'waiting'",
        [o.sequenceId, o.note.trim(), o.nowMs],
      );
      return null;
    },
  });
}

/** An item someone other than the Owner prepared is approved on its own, never in bulk. */
export async function heldFromBulk(db: Db, sequenceId: string): Promise<boolean> {
  const r = await db.query<{ n: number }>("select count(*)::int as n from owner_requests where sequence_id = $1 and status <> 'withdrawn'", [sequenceId]);
  return Number(r.rows[0].n) > 0;
}
