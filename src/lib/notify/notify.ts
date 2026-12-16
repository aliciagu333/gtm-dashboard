/**
 * CT-W/notify-founder (D203), BP-09's real notifier over `notifications_outbox` (D116 as amended
 * by D118, D410). In-app rows only here; the shape has no recipient, so nothing can address a
 * person in `people`. Email to the founder's own address is email-self.ts, one code path.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { nowMs as clockNowMs } from "../clock";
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

/**
 * BP-23 (F-S9-04, D563): the six real-time alert types. Everything else waits for the daily digest.
 * Older callers' names (meeting_booked, meeting_soon) are aliases of the two meeting types (D626).
 */
export const REALTIME_TYPES = ["positive_reply", "meeting_booked_or_changed", "meeting_in_2h", "opt_out", "send_failure", "bounce_spike"] as const;
export type RealtimeType = (typeof REALTIME_TYPES)[number];
const REALTIME = new Set<string>(REALTIME_TYPES);
const ALIASES: Record<string, RealtimeType> = { meeting_booked: "meeting_booked_or_changed", meeting_soon: "meeting_in_2h", reply_positive: "positive_reply" };

const TITLES: Record<string, string> = {
  positive_reply: "A prospect replied with interest",
  meeting_booked_or_changed: "A meeting was booked or changed",
  meeting_in_2h: "A meeting starts in 2 hours",
  opt_out: "Someone opted out",
  send_failure: "An email didn't send",
  bounce_spike: "More emails are bouncing than usual",
};
const TYPE = /^[a-z][a-z0-9_]{0,63}$/;

/**
 * Writes one founder notification inside the caller's open transaction (BP-23, D563): an in-app
 * row, plus a browser row when `realtime`. The payload never carries a `body` (it is dropped) and
 * the rows have no recipient. Other modules that raise an alert in their own transaction
 * (approval, reply handling) call this; nothing outside src/lib/notify/ writes the outbox.
 */
export async function notifyIn(
  tx: Pick<PgClient, "query">,
  input: { ws: string; type: string; payload: Record<string, unknown>; realtime: boolean; createdAtMs?: number },
): Promise<{ id: string }> {
  if (!TYPE.test(input.type) || input.type === "digest") throw new Error("unknown notification type");
  const { body: _dropped, ...payload } = input.payload;
  void _dropped;
  if (typeof payload.link === "string" && !isInAppLink(payload.link)) throw new Error("links must be in-app paths");
  const at = input.createdAtMs ?? clockNowMs();
  const id = crypto.randomUUID();
  for (const channel of input.realtime ? ["in_app", "browser"] : ["in_app"]) {
    await tx.query(
      "insert into notifications_outbox (id, workspace_id, type, channel, payload, created_at) values ($1, $2, $3, $4, $5::jsonb, to_timestamp($6::double precision / 1000))",
      [channel === "in_app" ? id : crypto.randomUUID(), input.ws, input.type, channel, JSON.stringify(payload), at],
    );
  }
  return { id };
}

/**
 * The one way to raise a founder notification (BP-23): an in-app row for every type (the digest
 * counts them), plus a browser row only for the six real-time types. The payload holds a title
 * and the subject's opaque id (and optional counts), never a draft or reply body, and no
 * recipient: emailing it is email-self.ts's one path (D116 as amended by D118).
 */
export async function notify(
  db: Db,
  input: { ws: string; type: string; subjectId?: string | null; counts?: Record<string, number>; nowMs?: number },
): Promise<{ ok: true; realtime: boolean; id: string }> {
  const type: string = ALIASES[input.type] ?? input.type;
  if (!TYPE.test(type) || type === "digest") throw new Error("unknown notification type");
  const realtime = REALTIME.has(type);
  const payload: Record<string, unknown> = { title: TITLES[type] ?? type.replace(/_/g, " ") };
  if (typeof input.subjectId === "string" && input.subjectId.length <= 128) payload.subjectId = input.subjectId;
  if (input.counts) {
    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(input.counts)) if (TYPE.test(k) && Number.isFinite(v)) counts[k] = Math.trunc(v);
    payload.counts = counts;
  }
  const key = crypto.randomUUID();
  const r = await db.writeInfra(`notify:${key}`, (tx) => notifyIn(tx, { ws: input.ws, type, payload, realtime, createdAtMs: input.nowMs }));
  return { ok: true, realtime, id: r.result?.id ?? key };
}
