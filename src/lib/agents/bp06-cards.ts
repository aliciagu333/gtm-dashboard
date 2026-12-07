/**
 * BP-06 agent helpers: the cards an agent may cite for one account, and a run-log row per
 * model call (F-X-07).
 *
 * usableCards(db, ws, accountId, nowMs) -> the account's cards that may back a row:
 *  - of THIS account: its subject is the account's domain, or a criterion check of this account
 *    cites it (AI-42: evidence of one account never attaches to another);
 *  - verified (the quote was found on the stored, readable snapshot, GC-F4);
 *  - fresh: a card behind a criterion check is fresh while the check has not expired; any other
 *    card while its source is at most 183 days old (AI-41);
 *  - not flagged Wrong (F-S2-07) and not from a source QX marked injection_suspected (D161).
 * `dated` is the card's date (check source date, else published, else fetched) for the trigger
 * window; `regulation` marks a regulation trigger (90-day window instead of 30).
 */
import type { Db } from "../db/open";
import type { ModelResult } from "../ai/types";
import { finishRun, startRun } from "../ai/runlog";

export const DAY_MS = 86_400_000;
/** "6 months or newer" for a card that no criterion check dates (AGENTS §3 agent 6). */
export const CARD_MAX_AGE_DAYS = 183;

export interface UsableCard {
  cardId: string;
  claim: string;
  quote: string;
  url: string;
  publishedAt: string | null;
  /** Whole days between the card's date and nowMs. */
  ageDays: number;
  regulation: boolean;
}

interface Row {
  id: string;
  claim_text: string;
  quote: string;
  url: string;
  published_at: string | null;
  age_days: number;
  regulation: boolean | null;
}

export async function usableCards(db: Db, ws: string, accountId: string, nowMs: number): Promise<UsableCard[]> {
  const r = await db.query<Row>(
    `with a as (select id, domain_norm from accounts where id::text = $2 and workspace_id = $1),
          t as (select to_timestamp($3::double precision / 1000.0) as at)
     select e.id, e.claim_text, e.quote, s.url, s.published_at::text as published_at,
            floor(extract(epoch from (t.at - coalesce(k.source_date, s.published_at, s.fetched_at))) / 86400)::int as age_days,
            k.is_regulation as regulation
       from evidence_claims e
       join sources s on s.id = e.source_id
       cross join a cross join t
       left join lateral (
         select x.source_date, x.expires_at, x.is_regulation from criterion_checks x
          where x.account_id = a.id and x.claim_id = e.id order by x.checked_at desc limit 1
       ) k on true
      where e.workspace_id = $1
        and (e.subject = a.domain_norm or exists (select 1 from criterion_checks y where y.account_id = a.id and y.claim_id = e.id))
        and e.excerpt_found and e.flagged_wrong_at is null
        and s.outcome = 'ok' and not s.injection_suspected
        and case when k.source_date is not null or k.expires_at is not null
                 then k.expires_at is null or k.expires_at > t.at
                 else coalesce(s.published_at, s.fetched_at) >= t.at - make_interval(days => $4) end
      order by e.created_at, e.id`,
    [ws, accountId, nowMs, CARD_MAX_AGE_DAYS],
  );
  return r.rows.map((x) => ({
    cardId: x.id,
    claim: x.claim_text,
    quote: x.quote,
    url: x.url,
    publishedAt: x.published_at,
    ageDays: Number(x.age_days),
    regulation: x.regulation === true,
  }));
}

/** No URL, `www.` host, markdown link or HTML tag in model text (AGENTS §0, AI-08). */
export function hasUrlOrMarkup(text: string): boolean {
  return /(https?:\/\/|\bwww\.|\]\(|<\/?[a-z][^>]*>)/i.test(text);
}

export const wordCount = (s: string): number => s.trim().split(/\s+/).filter(Boolean).length;

/**
 * Wraps one injected model call in a run-log row (agent_runs). The seams the tests inject
 * return raw JSON, not a ModelResult, so the row records outcome ok / error with no cost.
 */
export async function loggedCall<T>(db: Db, ws: string, jobType: string, input: unknown, call: () => Promise<T>): Promise<T> {
  const { runId } = await startRun(db, { ws, jobType, model: "injected", promptVersion: `${jobType}.v1` });
  const result = (outcome: "ok" | "error", message: string | null): ModelResult => ({
    outcome,
    text: null,
    blocks: [],
    stopReason: null,
    stopDetails: null,
    usage: { input_tokens: 0, output_tokens: 0 },
    model: "injected",
    requestId: null,
    attempts: 1,
    costUsd: 0,
    errorCode: outcome === "error" ? "seam_error" : null,
    message,
    tokenRetries: 0,
    toolUseDropped: false,
  });
  try {
    const out = await call();
    await finishRun(db, runId, { result: result("ok", null), input, output: out });
    return out;
  } catch (e) {
    await finishRun(db, runId, { result: result("error", e instanceof Error ? e.message : "model call failed"), input });
    throw e;
  }
}
