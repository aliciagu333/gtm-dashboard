/**
 * "Where this came from" for one person (F-S2-04, ACCT.lineage): every source the person was
 * found on, with its date and link, and the messages sent to them. Messages arrive with BP-12b;
 * until then the list is empty and the panel says "No messages yet".
 */
import type { PgClient } from "../db/client";

type Reader = Pick<PgClient, "query">;

export interface LineageSource {
  url: string;
  date: string | null;
  cardId: string;
  sourceGone: boolean;
}

export interface PersonLineage {
  sources: LineageSource[];
  messages: { at: string; subject: string }[];
  emptyMessages: string;
}

export const NO_MESSAGES = "No messages yet";

export async function personLineage(db: Reader, ws: string, personId: string): Promise<PersonLineage> {
  const r = await db.query<{ card_id: string; url: string; date: string | null; gone: boolean }>(
    `select e.id as card_id, s.url,
            to_char(coalesce(s.published_at, s.fetched_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as date,
            coalesce(latest.outcome in ('not_found', 'blocked'), false) as gone
       from people p
       join lateral unnest(p.source_claim_ids) with ordinality as u(claim_id, n) on true
       join evidence_claims e on e.id = u.claim_id and e.workspace_id = p.workspace_id
       join sources s on s.id = e.source_id and s.workspace_id = p.workspace_id and s.outcome = 'ok'
       left join lateral (
         select x.outcome from sources x where x.workspace_id = s.workspace_id and x.url = s.url
          order by x.fetched_at desc, x.created_at desc limit 1
       ) latest on true
      where p.id::text = $2 and p.workspace_id::text = $1
      order by u.n`,
    [ws, personId],
  );
  const seen = new Set<string>();
  const sources: LineageSource[] = [];
  for (const row of r.rows) {
    if (seen.has(row.card_id)) continue;
    seen.add(row.card_id);
    sources.push({ url: row.url, date: row.date, cardId: row.card_id, sourceGone: row.gone === true });
  }
  return { sources, messages: [], emptyMessages: NO_MESSAGES };
}
