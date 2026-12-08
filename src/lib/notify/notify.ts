/**
 * CT-W/notify-founder (D203), BP-09's real notifier over `notifications_outbox` (D116 as amended
 * by D118, D410). In-app rows only here; the shape has no recipient, so nothing can address a
 * person in `people`. Email to the founder's own address is email-self.ts, one code path.
 */
import type { Db } from "../db/open";
import type { FounderNotification, FounderNotifier, NotificationKind, StoredNotification } from "../contracts/notify";

const KINDS = new Set<NotificationKind>(["reply_positive", "meeting_request", "meeting_booked", "meeting_prep", "health_pause", "optout_confirm_failed", "security", "weekly", "digest", "other"]);

/** An in-app path only: "/x", never "//host" or a scheme. */
export const isInAppLink = (link: string): boolean => link.startsWith("/") && !link.startsWith("//") && !/[\\\s]/.test(link);

interface Row {
  id: string;
  type: string;
  payload: { title?: string; body?: string; link?: string };
  safety: boolean;
  created_at: string;
  read_at: string | null;
}

const toStored = (r: Row): StoredNotification => {
  const out: StoredNotification = {
    id: r.id,
    kind: (KINDS.has(r.type as NotificationKind) ? r.type : "other") as NotificationKind,
    title: r.payload?.title ?? "",
    safety: !!r.safety,
    createdAt: r.created_at,
    readAt: r.read_at,
  };
  if (r.payload?.body !== undefined) out.body = r.payload.body;
  if (r.payload?.link !== undefined) out.link = r.payload.link;
  return out;
};

export function createFounderNotifier(db: Db): FounderNotifier {
  return {
    async notify(ws: string, n: FounderNotification) {
      if (!KINDS.has(n.kind)) throw new Error("unknown notification kind");
      if (typeof n.title !== "string" || n.title.trim() === "" || n.title.length > 300) throw new Error("a notification needs a short title");
      if (n.link !== undefined && !isInAppLink(n.link)) throw new Error("links must be in-app paths");
      const id = crypto.randomUUID();
      await db.writeInfra(`notify:${id}`, async (tx) => {
        await tx.query("insert into notifications_outbox (id, workspace_id, type, channel, payload, safety) values ($1, $2, $3, 'in_app', $4::jsonb, $5)", [
          id,
          ws,
          n.kind,
          JSON.stringify({ title: n.title, ...(n.body !== undefined ? { body: n.body.slice(0, 500) } : {}), ...(n.link !== undefined ? { link: n.link } : {}) }),
          !!n.safety,
        ]);
      });
      return { id };
    },
    async unread(ws: string) {
      const r = await db.query<Row>(
        `select id, type, payload, safety, to_char(created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at, null::text as read_at
           from notifications_outbox where workspace_id = $1 and channel = 'in_app' and read_at is null order by created_at, id`,
        [ws],
      );
      return r.rows.map(toStored);
    },
    async markRead(ws: string, id: string) {
      await db.writeInfra(`notify.read:${id}:${crypto.randomUUID()}`, async (tx) => {
        await tx.query("update notifications_outbox set read_at = now() where id = $1 and workspace_id = $2 and read_at is null", [id, ws]);
      });
    },
  };
}
