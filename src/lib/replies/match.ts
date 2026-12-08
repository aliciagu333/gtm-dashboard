/**
 * EM-35: a reply from another address still finds its account: first by the message it answers
 * (In-Reply-To / References against our sent Message-IDs), then by the Gmail thread, then by the
 * sender's domain against the account's domain. A stranger matches nothing.
 */
import type { PgClient } from "../db/client";

type Q = Pick<PgClient, "query">;

export interface ReplyMatch {
  accountId: string;
  by: "message_id" | "thread" | "domain";
}

const domainOf = (from: string): string | null => {
  const m = /<([^>]+)>/.exec(from);
  const addr = (m ? m[1] : from).trim().toLowerCase();
  const at = addr.lastIndexOf("@");
  return at > 0 ? addr.slice(at + 1) : null;
};

export async function matchReplyAccount(
  db: Q,
  ws: string,
  msg: { from: string; threadId: string | null; inReplyTo: string | null; references: string[] },
): Promise<ReplyMatch | null> {
  const ids = [msg.inReplyTo, ...msg.references].filter((x): x is string => !!x && x.trim() !== "").map((x) => x.trim());
  if (ids.length) {
    const r = await db.query<{ account_id: string }>(
      "select account_id from sends where workspace_id = $1 and message_id = any($2::text[]) and account_id is not null order by created_at desc limit 1",
      [ws, ids],
    );
    if (r.rows[0]) return { accountId: r.rows[0].account_id, by: "message_id" };
  }
  if (msg.threadId) {
    const r = await db.query<{ account_id: string }>(
      "select account_id from sends where workspace_id = $1 and provider_thread_id = $2 and account_id is not null order by created_at desc limit 1",
      [ws, msg.threadId],
    );
    if (r.rows[0]) return { accountId: r.rows[0].account_id, by: "thread" };
  }
  const domain = domainOf(msg.from);
  if (domain) {
    const r = await db.query<{ id: string }>("select id from accounts where workspace_id = $1 and domain_norm = $2 limit 1", [ws, domain]);
    if (r.rows[0]) return { accountId: r.rows[0].id, by: "domain" };
  }
  return null;
}
