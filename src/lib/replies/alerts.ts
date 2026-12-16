/**
 * Reply alerts (GC-J6, F-S5-03): positive replies and meeting requests, as BP-15 wrote them to
 * BP-09's notifications_outbox. Only alerts whose reply still exists are listed (DB-20), unread
 * ones, newest first; they survive a reload because they live in the database (UI-53). Opening one
 * marks it seen through the action wrapper (ALERT.open).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { hasTable, replyToMs as toMs } from "./store";
import { replyIsoOf as isoOf } from "./cards";

type Q = Pick<PgClient, "query">;

export interface ReplyAlert {
  alertId: string;
  replyId: string;
  kind: "reply_positive" | "meeting_request";
  title: string;
  link: string;
  createdAt: string;
}

export async function pendingReplyAlerts(db: Q): Promise<ReplyAlert[]> {
  if (!(await hasTable(db, "notifications_outbox"))) return [];
  const r = await db.query<{ id: string; reply_id: string; type: string; title: string | null; link: string | null; created_at: unknown }>(
    `select n.id, r.id as reply_id, n.type, n.payload->>'title' as title, n.payload->>'link' as link, n.created_at
       from notifications_outbox n
       join replies r on r.id::text = n.payload->>'replyId'
      where n.channel = 'in_app' and n.read_at is null and n.type in ('reply_positive','meeting_request')
        and r.status not in ('dont_reply')
      order by n.created_at desc, n.id`,
  );
  return r.rows.map((x) => ({
    alertId: x.id,
    replyId: x.reply_id,
    kind: x.type as ReplyAlert["kind"],
    title: x.title ?? "New reply",
    link: x.link ?? `/?reply=${x.reply_id}`,
    createdAt: isoOf(toMs(x.created_at)),
  }));
}

/** ALERT.open: the alert is marked seen (in-app row) and the card opens. */
export function markAlertSeen(db: Db, ctx: ActionContext, input: { alertId: string }): Promise<ActionResult<null>> {
  return runAction(db, ctx, {
    name: "reply.alert_seen",
    idempotencyId: `reply.alert_seen:${input.alertId}`,
    input,
    subject: input.alertId,
    validate: (i) => (typeof (i as { alertId?: unknown }).alertId === "string" ? true : "No alert was named."),
    run: async (tx) => {
      await tx.query("update notifications_outbox set read_at = now() where id = $1 and channel = 'in_app' and read_at is null", [input.alertId]);
      return null;
    },
  });
}
