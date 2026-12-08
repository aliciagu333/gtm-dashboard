/**
 * Variant detail (BP-28, F-S7-08, D614): n, the posterior mean and its 90% range, and the
 * segment, from BP-19's posteriorSummary, the same function the Last week digest uses. Under 20
 * trials (or fewer than 5 events) it shows counts and "Too early to tell", never a percentage;
 * 20–99 shows counts and the range; 100 or more the % with its range.
 * Counts come from the learning log (BP-06 `events`): a trial is an account approved on the
 * variant in the window, a success one with a positive human reply. With no log yet, no data.
 */
import type { PgClient } from "@/lib/db/client";
import { posteriorSummary } from "./stats";

type Reader = Pick<PgClient, "query">;

export const VARIANT_WINDOW_DAYS = 7;
const DAY_MS = 86_400_000;

export type VariantDisplay = "too_early" | "counts_range" | "percent_range";

export interface VariantNumbers {
  variantId: string;
  segment: string;
  n: number;
  events: number;
  mean: number;
  low90: number;
  high90: number;
}

export interface VariantDetail extends VariantNumbers {
  display: VariantDisplay;
  pointPct: number | null;
  text: string;
}

const DISPLAY: Record<string, VariantDisplay> = { too_early: "too_early", range: "counts_range", percent: "percent_range" };

async function counts(db: Reader, ws: string, nowMs: number, filter?: { variantId: string; segmentId: string }) {
  const from = nowMs - VARIANT_WINDOW_DAYS * DAY_MS;
  try {
    const r = await db.query<{ variant_id: string; segment_id: string; segment: string; n: number; e: number }>(
      `select e.variant_id, coalesce(e.segment_id::text, '') as segment_id, coalesce(s.hypothesis, '') as segment,
              count(distinct e.account_id) filter (where e.type = 'approve')::int as n,
              count(distinct e.account_id) filter (where e.type = 'reply' and coalesce(e.payload->>'intent', '') = 'interested'
                                                   and coalesce((e.payload->>'human')::boolean, false))::int as e
         from events e left join segments s on s.id = e.segment_id
        where e.workspace_id = $1 and e.variant_id is not null
          and e.at >= to_timestamp($2 / 1000.0) and e.at < to_timestamp($3 / 1000.0)
          ${filter ? "and e.variant_id = $4 and (coalesce(e.segment_id::text, '') = $5 or s.hypothesis = $5)" : ""}
        group by 1, 2, 3`,
      filter ? [ws, from, nowMs, filter.variantId, filter.segmentId] : [ws, from, nowMs],
    );
    return r.rows.map((x) => ({ variantId: x.variant_id, segmentId: x.segment_id, segment: x.segment, n: Number(x.n), events: Math.min(Number(x.e), Number(x.n)) }));
  } catch {
    // The learning log (BP-06) isn't there yet: no data, which reads "Too early to tell".
    return [];
  }
}

function numbers(variantId: string, segment: string, n: number, events: number, locale?: string) {
  const s = posteriorSummary({ trials: n, events, locale });
  return { s, row: { variantId, segment, n: s.n, events: s.events, mean: s.mean, low90: s.low90, high90: s.high90 } };
}

/** The Last week numbers per variant and segment (the digest rows), from the same function. */
export async function variantDigest(db: Reader, ws: string, opts: { nowMs: number; locale?: string }): Promise<{ variants: VariantNumbers[] }> {
  const rows = await counts(db, ws, opts.nowMs);
  return { variants: rows.map((c) => numbers(c.variantId, c.segment || c.segmentId, c.n, c.events, opts.locale).row) };
}

export async function variantDetail(
  db: Reader,
  ws: string,
  input: { variantId: string; segmentId: string; segmentLabel?: string; nowMs: number; locale?: string },
): Promise<VariantDetail> {
  const [c] = await counts(db, ws, input.nowMs, { variantId: input.variantId, segmentId: input.segmentId });
  const { s, row } = numbers(input.variantId, input.segmentLabel ?? (c?.segment || input.segmentId), c?.n ?? 0, c?.events ?? 0, input.locale);
  const display = DISPLAY[s.display.tier] ?? "too_early";
  return { ...row, display, pointPct: display === "percent_range" ? Math.round(s.mean * 1000) / 10 : null, text: s.display.text };
}
