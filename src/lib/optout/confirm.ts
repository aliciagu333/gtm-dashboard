/**
 * The 48 h opt-out confirmation (GC-D5, F-S4-05). The opt-out itself took effect at once; 48 h is
 * a confirmation, not the deadline. For every opt-out whose confirmation is due, this job checks
 * that nothing unsent to that person remains in ANY workspace (steps in any channel, queued sends)
 * and logs the result on the opt_out_events row. If anything remains, the workspace's sending is
 * blocked (workspaces.paused_at, a health event) and a safety alert goes to the founder in the app.
 */
import type { Db } from "../db/open";
import { CANCELLED_ON_OPT_OUT } from "../suppression/suppress";

const ts = (p: string) => `to_timestamp(${p}::double precision / 1000)`;

export interface OptOutConfirmation {
  /** Opt-outs whose 48 h confirmation ran now. */
  checked: number;
  /** Unsent items still addressed to an opted-out person. */
  leftovers: number;
  blocked: boolean;
  alerted: boolean;
}

interface DueEvent {
  id: string;
  person_id: string | null;
  email: string | null;
}

export async function runOptOutConfirmation(db: Db, ws: string, nowMs: number): Promise<OptOutConfirmation> {
  const due = await db.query<DueEvent>(
    `select e.id, e.person_id, lower(btrim(coalesce(p.email, r.from_address))) as email
       from opt_out_events e
       left join people p on p.id = e.person_id
       left join replies r on r.id = e.reply_id
      where e.workspace_id = $1 and e.confirmed_at is null and e.confirm_due_at <= ${ts("$2")}
      order by e.confirm_due_at, e.id`,
    [ws, nowMs],
  );
  if (!due.rows.length) return { checked: 0, leftovers: 0, blocked: false, alerted: false };

  const r = await db.writeOnce(`optout.confirm:${ws}:${nowMs}:${due.rows.map((e) => e.id).join(",")}`, async (tx) => {
    let leftovers = 0;
    const found: string[] = [];
    for (const e of due.rows) {
      const email = e.email?.trim() ? e.email : null;
      // Everyone at that address in every workspace, plus the person themselves.
      const steps = await tx.query<{ n: number }>(
        `select count(*)::int as n from sequence_steps st
          where st.status = any($3::text[])
            and (st.person_id = $1::uuid
                 or ($2::text is not null and st.person_id in (select id from people where lower(btrim(email)) = $2)))`,
        [e.person_id, email, [...CANCELLED_ON_OPT_OUT]],
      );
      const sends = await tx.query<{ n: number }>(
        `select count(*)::int as n from sends
          where status = 'queued' and (person_id = $1::uuid or ($2::text is not null and lower(btrim(recipient)) = $2))`,
        [e.person_id, email],
      );
      const n = Number(steps.rows[0].n) + Number(sends.rows[0].n);
      leftovers += n;
      if (n > 0) found.push(e.id);
      await tx.query(`update opt_out_events set confirmed_at = ${ts("$2")}, leftover_found = $3 where id = $1`, [e.id, nowMs, n > 0]);
    }
    if (leftovers > 0) {
      await tx.query(`update workspaces set paused_at = coalesce(paused_at, ${ts("$2")}), paused_reason = coalesce(paused_reason, 'health') where id = $1`, [ws, nowMs]);
      await tx.query("insert into health_events (workspace_id, scope, scope_id, metric, value, action, created_at) values ($1, 'workspace', $2, 'optout_leftover', $3, 'pause', " + ts("$4") + ")", [
        ws,
        ws,
        leftovers,
        nowMs,
      ]);
      await tx.query("insert into notifications_outbox (workspace_id, type, channel, payload, safety) values ($1, 'optout_confirm_failed', 'in_app', $2::jsonb, true)", [
        ws,
        JSON.stringify({
          title: "Sending is paused: something was still queued to a person who opted out",
          body: "We stopped all sending in this workspace. Open Suppression to check what was left, then resume from Sending health.",
          link: "/suppression",
        }),
      ]);
    }
    await tx.query("select audit_append($1, 'system', null, $2, null, $3::jsonb)", [
      ws,
      leftovers > 0 ? "optout.confirm_failed" : "optout.confirmed",
      JSON.stringify({ checked: due.rows.length, leftovers, events: found }),
    ]);
    return { checked: due.rows.length, leftovers, blocked: leftovers > 0, alerted: leftovers > 0 };
  });
  return r.result ?? { checked: 0, leftovers: 0, blocked: false, alerted: false };
}
