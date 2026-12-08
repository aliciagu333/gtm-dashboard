/**
 * CT-W/reply-intents (D203): the triaged replies BP-15 stores, for BP-19 (learning from positive
 * human replies, LG-2) and BP-26 (not-now, referral and out-of-office follow-ups). "human" is the
 * header verdict (EM-36), never a model label. Read only.
 */
import type { PgClient } from "../db/client";
import type { ReplyIntentReader, TriagedReply } from "../contracts/replies";
import { replyIsoOf as isoOf } from "./cards";
import { replyToMs as toMs } from "./store";

export function createReplyIntentReader(db: Pick<PgClient, "query">): ReplyIntentReader {
  return {
    async since(ws: string, fromIso: string): Promise<TriagedReply[]> {
      const r = await db.query<{ id: string; account_id: string | null; person_id: string | null; intent: TriagedReply["intent"]; is_auto_reply: boolean; received_at: unknown }>(
        `select r.id, coalesce(r.account_id, p.account_id) as account_id, r.person_id, r.intent, r.is_auto_reply, r.received_at
           from replies r left join people p on p.id = r.person_id
          where r.workspace_id = $1 and r.intent is not null and r.received_at >= $2::timestamptz
          order by r.received_at, r.id`,
        [ws, fromIso],
      );
      return r.rows.map((x) => ({
        replyId: x.id,
        accountId: x.account_id,
        personId: x.person_id,
        intent: x.intent,
        human: !x.is_auto_reply,
        receivedAt: isoOf(toMs(x.received_at)),
      }));
    },
  };
}
