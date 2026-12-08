/**
 * The objection log (BP-27, D600). BP-17's outcome card already captures objections: confirmed
 * outcomes are read here (no second capture). Confirmed win/loss answers add their own rows
 * (source winloss). The same objection is grouped, with "seen N times".
 */
import type { PgClient } from "../db/client";

export type ObjectionSource = "meeting_outcome" | "winloss";
export interface ObjectionEntry {
  text: string;
  seen: number;
  sources: ObjectionSource[];
}

export async function listObjections(db: Pick<PgClient, "query">, ws: string): Promise<ObjectionEntry[]> {
  const r = await db.query<{ text: string; source: ObjectionSource }>(
    `select btrim(x.text) as text, 'meeting_outcome' as source
       from meeting_outcomes o join meetings m on m.id = o.meeting_id,
            lateral unnest(case when cardinality(o.objections) > 0 then o.objections
                                else array(select jsonb_array_elements_text(coalesce(o.prefill->'objections', '[]'::jsonb))) end) as x(text)
      where m.workspace_id = $1 and o.confirmed and btrim(x.text) <> ''
     union all
     select btrim(text), source from objections where workspace_id = $1 and confirmed_at is not null`,
    [ws],
  );
  const by = new Map<string, ObjectionEntry>();
  for (const row of r.rows) {
    const key = row.text.toLowerCase();
    const e = by.get(key) ?? { text: row.text, seen: 0, sources: [] };
    e.seen++;
    if (!e.sources.includes(row.source)) e.sources.push(row.source);
    by.set(key, e);
  }
  return [...by.values()].sort((a, b) => b.seen - a.seen || a.text.localeCompare(b.text));
}
