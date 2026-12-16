/**
 * Tiers A–D (F-S2-20, GC-J3), set by code from the account_fit view, never by a model:
 * - A: gates pass, required criteria met, N ≥ 7 and a fresh trigger (≤ 30 days; 90 for a
 *   regulation trigger). A goes to the Owner's approval queue (BP-08).
 * - B: the same without a fresh trigger. The stale trigger still counts toward N while its
 *   criterion's own window holds (D104).
 * - C: N 5–6. D: N < 5, failed gates (a disqualifier) or a missing required criterion.
 * The trigger criterion is the stage's "Why now" (AGENTS §4): pre-seed #9, seed #7, Series A+ #4.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import type { CompanyStage } from "../contracts/stage-config";
import type { Tier } from "./schemas";

type Reader = Pick<PgClient, "query">;

export const FRESH_TRIGGER_MAX_DAYS = 30;
export const FRESH_REGULATION_DAYS = 90;
export const TRIGGER_POSITION: Record<CompanyStage, number> = { pre_seed: 9, seed: 7, series_a_plus: 4 };

export interface TierInput {
  gatesPass: boolean;
  met: number;
  requiredMet: boolean;
  /** Whole days since the trigger's source date, or null when no fresh-enough trigger is met. */
  triggerAgeDays: number | null;
  regulation?: boolean;
}

export function tierFor(i: TierInput): Tier {
  const met = Number.isFinite(i.met) ? Math.max(0, Math.min(10, Math.trunc(i.met))) : 0;
  if (!i.gatesPass || !i.requiredMet) return met >= 5 && met <= 6 && i.gatesPass ? "C" : "D";
  if (met >= 7) {
    const limit = i.regulation ? FRESH_REGULATION_DAYS : FRESH_TRIGGER_MAX_DAYS;
    const fresh = i.triggerAgeDays !== null && i.triggerAgeDays >= 0 && i.triggerAgeDays <= limit;
    return fresh ? "A" : "B";
  }
  return met >= 5 ? "C" : "D";
}

interface Facts {
  met: number;
  required_met: number;
  required_total: number;
  disqualifier: string | null;
  stage: CompanyStage | null;
  trigger_age: number | null;
  regulation: boolean | null;
}

/** Reads what the tier needs: the view's integers, the gate and the stage's trigger check. */
async function factsOf(db: Reader, ws: string, accountId: string): Promise<Facts | null> {
  const r = await db.query<Facts>(
    `select coalesce(f.met, 0)::int as met, coalesce(f.required_met, 0)::int as required_met,
            coalesce(f.required_total, 0)::int as required_total, a.disqualifier, w.current_stage as stage,
            t.age as trigger_age, t.regulation
       from accounts a
       join workspaces w on w.id = a.workspace_id
       left join account_fit f on f.account_id = a.id
       left join lateral (
         select floor(extract(epoch from (now() - k.source_date)) / 86400)::int as age, k.is_regulation as regulation
           from criterion_checks k
           join icp_criteria c on c.id = k.criterion_id
           join agent_configs g on g.rubric_id = c.rubric_id and g.workspace_id = a.workspace_id and g.stage = w.current_stage
          where k.account_id = a.id and k.state = 'met' and k.claim_id is not null and k.expires_at > now()
            and c.position = case w.current_stage when 'pre_seed' then 9 when 'seed' then 7 else 4 end
            and g.version = (select max(x.version) from agent_configs x where x.workspace_id = a.workspace_id and x.stage = w.current_stage)
          order by k.source_date desc
          limit 1
       ) t on true
      where a.id::text = $2 and a.workspace_id = $1`,
    [ws, accountId],
  );
  return r.rows[0] ?? null;
}

/** The tier the account should have now (no write). */
export async function computeTier(db: Reader, ws: string, accountId: string): Promise<Tier | null> {
  const f = await factsOf(db, ws, accountId);
  if (!f) return null;
  return tierFor({
    gatesPass: f.disqualifier === null,
    met: Number(f.met),
    requiredMet: Number(f.required_met) >= Number(f.required_total),
    triggerAgeDays: f.trigger_age === null ? null : Number(f.trigger_age),
    regulation: f.regulation === true,
  });
}

/** Re-tier inside the caller's transaction; returns the new tier ("D" for an unknown account). */
export async function retierWith(tx: PgClient, ws: string, accountId: string): Promise<Tier> {
  const tier = (await computeTier(tx, ws, accountId)) ?? "D";
  await tx.query("update accounts set tier = $3 where id::text = $2 and workspace_id = $1 and tier is distinct from $3", [ws, accountId, tier]);
  return tier;
}

/** Re-tier one account (agent write, outside the founder's action wrapper: D# BP-05a). */
export async function retierAccount(db: Db, ws: string, accountId: string): Promise<Tier> {
  const r = await db.writeInfra(`retier:${accountId}:${crypto.randomUUID()}`, (tx) => retierWith(tx, ws, accountId));
  return r.result ?? "D";
}

/** Same as retierAccount for every given account (a stage switch, the verifier's daily run). */
export async function retierAccounts(db: Db, ws: string, accountIds: string[]): Promise<Record<string, Tier>> {
  const out: Record<string, Tier> = {};
  for (const id of accountIds) out[id] = await retierAccount(db, ws, id);
  return out;
}
