/**
 * BP-09 notifications list (D410): the in-app list the founder reads, and marking one read
 * (an Owner action through the wrapper). Titles and links only, never a message body.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext } from "../db/action";

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  link: string | null;
  createdAt: string;
  read: boolean;
}

export async function listNotifications(db: Pick<PgClient, "query">, ws: string, opts: { limit?: number } = {}): Promise<{ items: NotificationItem[]; unread: number }> {
  const r = await db.query<{ id: string; type: string; payload: { title?: string; link?: string }; created_at: string; read: boolean }>(
    `select id, type, payload, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at, read_at is not null as read
       from notifications_outbox where workspace_id = $1 and channel = 'in_app'
      order by created_at desc, id desc limit $2`,
    [ws, Math.min(200, Math.max(1, opts.limit ?? 50))],
  );
  const n = await db.query<{ n: number }>("select count(*)::int as n from notifications_outbox where workspace_id = $1 and channel = 'in_app' and read_at is null", [ws]);
  return {
    items: r.rows.map((x) => ({ id: x.id, type: x.type, title: x.payload?.title ?? "", link: x.payload?.link ?? null, createdAt: x.created_at, read: !!x.read })),
    unread: Number(n.rows[0]?.n ?? 0),
  };
}

export async function markNotificationRead(db: Db, ctx: ActionContext, input: { id: string }): Promise<{ ok: true } | { ok: false; message: string }> {
  const r = await runAction(db, ctx, {
    name: "notification.read",
    idempotencyId: `notification.read:${String(input?.id)}`,
    subject: `notification:${String(input?.id)}`,
    run: async (tx) => {
      await tx.query("update notifications_outbox set read_at = now() where id::text = $1 and workspace_id = $2 and read_at is null", [String(input?.id), ctx.ws]);
    },
  });
  return r.ok ? { ok: true } : { ok: false, message: r.message };
}
