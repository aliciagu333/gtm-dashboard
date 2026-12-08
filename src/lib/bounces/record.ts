/**
 * Recording a bounce on its send (GC-C3, F-S4-16, EM-02, D470, D471). A bounce downgrades the
 * accepted send (bounce_kind, bounced_at; a 200 from Gmail is never "delivered"). A hard bounce
 * marks the person's address invalid for good (the people_invalid_forever trigger refuses any way
 * back), stops that person's unsent steps, and adds the address to suppression_global (reason
 * hard_bounce) so a restore from an older backup cannot bring it back. The Owner is then offered
 * another contact at the same account (BOUNCE.suggest). Nothing is ever retried.
 */
import type { PgClient } from "../db/client";
import type { Db } from "../db/open";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { suppressIn, CANCELLED_ON_OPT_OUT } from "../suppression/suppress";
import { isSuppressedTarget } from "../suppression/check";
import type { BounceKind } from "./classify";
import { storedKind } from "./classify";

type Q = Pick<PgClient, "query">;
const ts = (p: string) => `to_timestamp(${p}::double precision / 1000)`;

export interface RecordedBounce {
  sendId: string;
  kind: "hard" | "soft";
  personId: string | null;
  cancelledSteps: number;
}

/**
 * Inside an open transaction: mark the send bounced and, for a hard bounce, the address invalid,
 * the person's steps stopped and the address suppressed. A delayed report (4.x.x) changes nothing.
 */
export async function recordBounceIn(tx: Q, ws: string, i: { sendId: string; kind: BounceKind; nowMs: number }): Promise<RecordedBounce | null> {
  const stored = storedKind(i.kind);
  if (!stored) return null;
  // A hard report wins over an earlier soft one; the first bounce time is kept.
  const s = await tx.query<{ id: string; recipient: string; person_id: string | null }>(
    `update sends set bounce_kind = case when bounce_kind = 'hard' then 'hard' else $2 end,
                      bounced_at = coalesce(bounced_at, ${ts("$3")})
      where id = $1 returning id, recipient, person_id`,
    [i.sendId, stored, i.nowMs],
  );
  const send = s.rows[0];
  if (!send) return null;
  let personId = send.person_id;
  let cancelledSteps = 0;
  if (stored === "hard") {
    const address = send.recipient.trim().toLowerCase();
    const people = await tx.query<{ id: string }>(
      "select id from people where ($1::uuid is not null and id = $1) or lower(btrim(email)) = $2",
      [personId, address],
    );
    const ids = people.rows.map((p) => p.id);
    personId = personId ?? ids[0] ?? null;
    if (ids.length) {
      await tx.query("update people set email_status = 'invalid' where id = any($1::uuid[]) and email_status <> 'invalid'", [ids]);
      const st = await tx.query<{ id: string }>(
        "update sequence_steps set status = 'cancelled', cancel_reason = 'hard_bounce' where person_id = any($1::uuid[]) and status = any($2::text[]) returning id",
        [ids, [...CANCELLED_ON_OPT_OUT]],
      );
      cancelledSteps = st.rows.length;
    }
    if (/^[^@\s]+@[^@\s]+$/.test(address)) await suppressIn(tx, ws, { email: address }, "hard_bounce", { source: "bounce" });
  }
  return { sendId: send.id, kind: stored, personId, cancelledSteps };
}

/**
 * BOUNCE.suggest: another person at the same account whose address is usable (not invalid, not
 * suppressed). Null when there is none ("No other contact found").
 */
export async function suggestOtherContact(db: Db | Q, ws: string, personId: string): Promise<{ personId: string; name: string } | null> {
  const r = await db.query<{ id: string; name: string; email: string }>(
    `select o.id, o.name, o.email from people p
       join people o on o.account_id = p.account_id and o.id <> p.id and o.workspace_id = p.workspace_id
      where p.id = $1 and p.workspace_id = $2 and p.account_id is not null
        and o.email is not null and o.email_status <> 'invalid'
      order by (o.email_status in ('valid','founder_confirmed')) desc, o.created_at, o.id`,
    [personId, ws],
  );
  for (const o of r.rows) {
    if (!(await isSuppressedTarget(db, { email: o.email }))) return { personId: o.id, name: o.name };
  }
  return null;
}

export const BOUNCE_MESSAGES = {
  none: "No other contact found",
  notBounced: "This address hasn't bounced.",
  notOther: "That person can't be used instead.",
} as const;

class BounceRefusal extends Error {}

/**
 * BOUNCE.suggest pressed ("Use {other person} instead"): the bounced person's stopped steps are
 * re-created for the other contact as drafts on the same sequence, so the new email needs the
 * Owner's approval again (GC-A2). Owner only, through the action wrapper (audited).
 */
export async function useOtherContact(
  db: Db,
  ctx: ActionContext,
  a: { personId: string; otherPersonId: string; idempotencyId: string },
): Promise<ActionResult<{ personId: string; drafts: number }>> {
  return runAction(db, ctx, {
    name: "bounce.use_other_contact",
    idempotencyId: a.idempotencyId,
    subject: a.personId,
    run: async (tx) => {
      const bounced = await tx.query<{ email_status: string }>("select email_status from people where id = $1 and workspace_id = $2", [a.personId, ctx.ws]);
      if (bounced.rows[0]?.email_status !== "invalid") throw new BounceRefusal(BOUNCE_MESSAGES.notBounced);
      const other = await suggestOtherContact(tx, ctx.ws, a.personId);
      if (!other || other.personId !== a.otherPersonId) throw new BounceRefusal(other ? BOUNCE_MESSAGES.notOther : BOUNCE_MESSAGES.none);
      const steps = await tx.query<{ sequence_id: string; day_offset: number; channel: string }>(
        `select sequence_id, day_offset, channel from sequence_steps
          where person_id = $1 and workspace_id = $2 and status = 'cancelled' and cancel_reason = 'hard_bounce'
          order by step_no`,
        [a.personId, ctx.ws],
      );
      let drafts = 0;
      for (const s of steps.rows) {
        const next = await tx.query<{ n: number }>("select coalesce(max(step_no), 0)::int as n from sequence_steps where sequence_id = $1", [s.sequence_id]);
        await tx.query(
          `insert into sequence_steps (workspace_id, sequence_id, person_id, step_no, day_offset, channel, status, idempotency_key)
           values ($1, $2, $3, $4, $5, $6, 'draft', $7)`,
          [ctx.ws, s.sequence_id, a.otherPersonId, Number(next.rows[0].n) + 1, s.day_offset, s.channel, `bounce-other:${a.idempotencyId}:${drafts}`],
        );
        drafts++;
      }
      return { personId: a.otherPersonId, drafts };
    },
  }).catch((e: unknown) => {
    if (e instanceof BounceRefusal) return { ok: false as const, code: "invalid" as const, message: e.message };
    throw e;
  });
}
