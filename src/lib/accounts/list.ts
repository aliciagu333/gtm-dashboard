// BP-05b: the account list (F-S2-02) and ranking in words (F-S2-03).
//
// Fit is always "Meets N of 10" (plus "Required n of n" at pre-seed): integers from the
// account_fit rules, never a percentage, score or confidence (UI-59). The order comes from the
// verified (met and fresh) count, then the freshness of the newest met evidence, then the
// stage's trigger criterion ("Why now": pre-seed #9, seed #7, Series A+ #4, AGENTS §4), then
// the company name. Each row explains its rank in three plain reasons.
import { TRIGGER_POSITION } from "@/lib/research/tiers";
import type { Db } from "../db/open";
import { compareNames } from "../ui/names";

export type SortKey = "company" | "fit" | "reason" | "signal" | "strength" | "last_contacted" | "owner" | "stage_track";
const LIST_SORT_KEYS: readonly SortKey[] = ["company", "fit", "reason", "signal", "strength", "last_contacted", "owner", "stage_track"];
export type SortDir = "asc" | "desc";
export type Strength = "Strong" | "Some" | "None";
export type Tier = "A" | "B" | "C" | "D";
export type LastContactedFilter = "never" | "last_30_days" | "over_30_days";

export interface ListFilter {
  owner?: "you" | "unassigned";
  tier?: Tier;
  strength?: Strength;
  lastContacted?: LastContactedFilter;
}

export interface ListOptions {
  segmentId?: string | null;
  sort?: { key: SortKey; dir: SortDir } | null;
  filter?: ListFilter;
  locale?: string;
}

export interface AccountRow {
  accountId: string;
  company: string;
  fitLabel: string;
  requiredLabel: string | null;
  reason: string;
  signal: string | null;
  strength: Strength;
  lastContacted: string | null;
  owner: "You" | "Unassigned" | "Teammate";
  stageTrack: string;
  tier: Tier | null;
  why: [string, string, string];
}

/** The stage's "Why now" criterion (AGENTS §4): pre-seed #9, seed #7, Series A+ #4. */

/** Account status in the founder's words (DATA_MODEL §2 account_status). */
export const STAGE_TRACK: Record<string, string> = {
  universe: "Found",
  watch: "Watching",
  queued: "Being prepared",
  awaiting_owner: "Waiting for you",
  approved: "Approved",
  in_sequence: "In sequence",
  replied: "Replied",
  meeting: "Meeting",
  opportunity: "Opportunity",
  won: "Won",
  lost: "Lost",
  suppressed: "Do not contact",
  parked: "Parked",
};

const SIGNAL_WORDS: Record<string, string> = {
  news: "In the news",
  hiring: "Hiring",
  funding: "New funding",
  launch: "New launch",
  docs: "Docs updated",
  github: "Code activity",
};

const STRENGTH_ORDER: Record<Strength, number> = { None: 0, Some: 1, Strong: 2 };
const DAY_MS = 86_400_000;

export interface Raw {
  id: string;
  name: string;
  status: string;
  tier: Tier | null;
  owner_kind: "you" | "unassigned" | "teammate";
  met: number;
  criteria_total: number;
  required_met: number;
  required_total: number;
  newest_met_ms: number | null;
  trigger_met: boolean;
  hosts: number;
  signal: string | null;
  reason: string | null;
  last_contacted: string | null;
  last_contacted_age_ms: number | null;
  /** BP-25: a confirmed champion move (or referral) into an ICP-fit account ranks above tier A. */
  top_priority?: boolean;
}

export interface Ranked extends Raw {
  rank: number;
  why: [string, string, string];
}

async function readRaw(db: Db, ws: string, segmentId: string | null | undefined): Promise<{ stage: string | null; rows: Raw[] }> {
  const w = await db.query<{ stage: string | null }>("select current_stage as stage from workspaces where id = $1", [ws]);
  const stage = w.rows[0]?.stage ?? null;
  const trigger = stage ? (TRIGGER_POSITION[stage as keyof typeof TRIGGER_POSITION] ?? 0) : 0;
  const r = await db.query<Raw>(
    `with active as (
       select c.id as criterion_id, c.position, c.required
         from agent_configs g
         join workspaces w on w.id = g.workspace_id and w.current_stage = g.stage
         join icp_criteria c on c.rubric_id = g.rubric_id
        where g.workspace_id = $1
          and g.version = (select max(x.version) from agent_configs x where x.workspace_id = g.workspace_id and x.stage = g.stage)
     ),
     scope as (
       select a.* from accounts a
        where a.workspace_id = $1
          and ($2::uuid is null or a.segment_id = $2::uuid)
          and a.status <> 'suppressed'
          -- BP-25 (D588): light rows agent 1 found and nobody researched yet are a count and a
          -- paged search, not list rows, so 50,000 of them keep UI-92.
          and not (a.universe_light and a.status = 'universe'
                   and not exists (select 1 from criterion_checks c where c.account_id = a.id))
     ),
     latest as (
       select distinct on (k.account_id, c.position)
              k.account_id, c.position, k.state, k.claim_id, k.expires_at, k.source_date
         from criterion_checks k
         join icp_criteria c on c.id = k.criterion_id
         join icp_rubrics r on r.id = c.rubric_id
         join workspaces w on w.id = k.workspace_id and w.current_stage = r.stage
        where k.workspace_id = $1
        order by k.account_id, c.position, k.checked_at desc, k.updated_at desc
     ),
     met as (
       select l.account_id, l.position, l.source_date, s.host, s.signal, e.claim_text, s.published_at
         from latest l
         join evidence_claims e on e.id = l.claim_id
         join sources s on s.id = e.source_id
        where l.state = 'met' and l.claim_id is not null and l.expires_at > now()
     ),
     agg as (
       select m.account_id,
              count(distinct m.position)::int as met,
              count(distinct m.host)::int as hosts,
              max(m.source_date) as newest_met,
              bool_or(m.position = $3) as trigger_met
         from met m group by m.account_id
     ),
     firstmet as (
       select distinct on (m.account_id) m.account_id, m.signal, m.claim_text
         from met m
        order by m.account_id, (m.position = $3) desc, m.source_date desc nulls last, m.position
     ),
     signal as (
       select distinct on (m.account_id) m.account_id, m.signal
         from met m where m.signal is not null
        order by m.account_id, m.source_date desc nulls last, m.position
     ),
     touch as (
       select h.account_id, max(h.at) as at
         from account_status_history h
        where h.workspace_id = $1 and h."to" = 'in_sequence'
        group by h.account_id
     ),
     req as (
       -- Same rule as the account_fit view (met = a sourced card inside its window), computed
       -- here from the rows already read instead of a second pass over every check.
       select m.account_id, count(distinct m.position) filter (where act.required)::int as required_met
         from met m join active act on act.position = m.position
        group by m.account_id
     ),
     totals as (
       select count(*)::int as criteria_total, (count(*) filter (where required))::int as required_total from active
     ),
     owners as (
       select user_id from memberships where workspace_id = $1 and role = 'owner' and user_id is not null
     )
     select a.id, a.name, a.status, a.tier,
            (a.top_priority_reason is not null) as top_priority,
            case when a.owner_user_id is null then 'unassigned'
                 when a.owner_user_id in (select user_id from owners) then 'you'
                 else 'teammate' end as owner_kind,
            coalesce(g.met, 0) as met,
            (select criteria_total from totals) as criteria_total,
            coalesce(q.required_met, 0) as required_met,
            (select required_total from totals) as required_total,
            (extract(epoch from g.newest_met) * 1000)::float8 as newest_met_ms,
            coalesce(g.trigger_met, false) as trigger_met,
            coalesce(g.hosts, 0) as hosts,
            sg.signal,
            fm.claim_text as reason,
            to_char(t.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as last_contacted,
            (extract(epoch from (now() - t.at)) * 1000)::float8 as last_contacted_age_ms
       from scope a
       left join agg g on g.account_id = a.id
       left join req q on q.account_id = a.id
       left join firstmet fm on fm.account_id = a.id
       left join signal sg on sg.account_id = a.id
       left join touch t on t.account_id = a.id`,
    [ws, segmentId ?? null, trigger],
  );
  return {
    stage,
    rows: r.rows.map((x) => ({
      ...x,
      met: Number(x.met),
      criteria_total: Number(x.criteria_total) || 10,
      required_met: Number(x.required_met),
      required_total: Number(x.required_total),
      hosts: Number(x.hosts),
      newest_met_ms: x.newest_met_ms == null ? null : Number(x.newest_met_ms),
      last_contacted_age_ms: x.last_contacted_age_ms == null ? null : Number(x.last_contacted_age_ms),
    })),
  };
}

function strengthOf(hosts: number): Strength {
  return hosts >= 2 ? "Strong" : hosts === 1 ? "Some" : "None";
}

function fitLabel(r: Raw): string {
  return `Meets ${r.met} of ${r.criteria_total}`;
}

function signalWord(signal: string | null): string | null {
  return signal ? (SIGNAL_WORDS[signal] ?? null) : null;
}

function ageWords(ms: number): string {
  const days = Math.max(0, Math.floor(ms / DAY_MS));
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.round(days / 7)} weeks ago`;
  return `${Math.round(days / 30)} months ago`;
}

/** Three distinct reasons in words: the verified count, the trigger ("Why now"), freshness. */
function whyOf(r: Raw, stage: string | null, nowMsValue: number): [string, string, string] {
  const first = r.met === 0 ? `Meets 0 of ${r.criteria_total} checks: none verified by a source yet` : r.met === 1 ? `Meets 1 of ${r.criteria_total} checks, each backed by a source` : `Meets ${r.met} of ${r.criteria_total} checks, each backed by a source`;
  const sig = signalWord(r.signal);
  let second: string;
  if (r.trigger_met) second = sig ? `Why now: ${sig.toLowerCase()} recently, a buying trigger for your stage` : "Why now: a recent buying trigger for your stage";
  else if (sig) second = `Recent signal: ${sig.toLowerCase()}, but no buying trigger yet`;
  else second = stage ? "No buying trigger found yet" : "No buying trigger found yet (set your stage first)";
  let third: string;
  if (r.newest_met_ms != null) third = `Newest evidence found ${ageWords(nowMsValue - r.newest_met_ms)}`;
  else third = "No recent evidence yet";
  if (r.hosts >= 2) third += ", from independent sources";
  return [first, second, third];
}

function rankCompare(a: Raw & { age_days: number | null }, b: Raw & { age_days: number | null }): number {
  if (!!a.top_priority !== !!b.top_priority) return a.top_priority ? -1 : 1;
  if (a.met !== b.met) return b.met - a.met;
  // Freshness in whole days of age, so evidence found minutes apart is a tie.
  const fa = a.age_days ?? Infinity;
  const fb = b.age_days ?? Infinity;
  if (fa !== fb) return fa < fb ? -1 : 1;
  if (a.trigger_met !== b.trigger_met) return a.trigger_met ? -1 : 1;
  const n = compareNames(a.name, b.name);
  if (n !== 0) return n;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

async function ranked(db: Db, ws: string, segmentId: string | null | undefined): Promise<{ stage: string | null; rows: Ranked[] }> {
  const { stage, rows } = await readRaw(db, ws, segmentId);
  const now = await db.query<{ ms: number }>("select (extract(epoch from now()) * 1000)::float8 as ms");
  const nowValue = Number(now.rows[0].ms);
  const aged = rows.map((r) => ({ ...r, age_days: r.newest_met_ms == null ? null : Math.floor((nowValue - r.newest_met_ms) / DAY_MS) }));
  const sorted = aged.sort(rankCompare);
  return { stage, rows: sorted.map((r, i) => ({ ...r, rank: i, why: whyOf(r, stage, nowValue) })) };
}

/** Accounts in rank order with their top 3 reasons. Suppressed accounts are never ranked. */
export async function rankAccounts(db: Db, ws: string, opts: { segmentId?: string | null } = {}): Promise<{ accountId: string; why: [string, string, string] }[]> {
  const { rows } = await ranked(db, ws, opts.segmentId);
  return rows.map((r) => ({ accountId: r.id, why: r.why }));
}

function toRow(r: Ranked, stage: string | null): AccountRow {
  return {
    accountId: r.id,
    company: r.name,
    fitLabel: fitLabel(r),
    requiredLabel: stage === "pre_seed" && r.required_total > 0 ? `Required ${r.required_met} of ${r.required_total}` : null,
    reason: r.reason ?? "No reason found yet",
    signal: signalWord(r.signal),
    strength: strengthOf(r.hosts),
    lastContacted: r.last_contacted,
    owner: r.owner_kind === "you" ? "You" : r.owner_kind === "unassigned" ? "Unassigned" : "Teammate",
    stageTrack: STAGE_TRACK[r.status] ?? "Found",
    tier: r.tier,
    why: r.why,
  };
}

function passes(r: Ranked, f: ListFilter): boolean {
  if (f.owner && r.owner_kind !== f.owner) return false;
  if (f.tier && r.tier !== f.tier) return false;
  if (f.strength && strengthOf(r.hosts) !== f.strength) return false;
  if (f.lastContacted) {
    const age = r.last_contacted_age_ms;
    if (f.lastContacted === "never" && age != null) return false;
    if (f.lastContacted === "last_30_days" && (age == null || age > 30 * DAY_MS)) return false;
    if (f.lastContacted === "over_30_days" && (age == null || age <= 30 * DAY_MS)) return false;
  }
  return true;
}

function columnCompare(key: SortKey, a: Ranked, b: Ranked, stage: string | null): number {
  switch (key) {
    case "company":
      return compareNames(a.name, b.name);
    case "fit":
      return a.met - b.met || (stage === "pre_seed" ? a.required_met - b.required_met : 0);
    case "reason":
      return compareNames(a.reason ?? "", b.reason ?? "");
    case "signal":
      return compareNames(signalWord(a.signal) ?? "", signalWord(b.signal) ?? "");
    case "strength":
      return STRENGTH_ORDER[strengthOf(a.hosts)] - STRENGTH_ORDER[strengthOf(b.hosts)];
    case "last_contacted": {
      // never first, then the oldest contact first (ascending)
      const ta = a.last_contacted ?? "";
      const tb = b.last_contacted ?? "";
      return ta < tb ? -1 : ta > tb ? 1 : 0;
    }
    case "owner":
      return compareNames(a.owner_kind, b.owner_kind);
    case "stage_track":
      return compareNames(STAGE_TRACK[a.status] ?? "", STAGE_TRACK[b.status] ?? "");
  }
}

/** One read of a list (rank order, rows built once): sort and filter it without the database. */
export interface AccountListData {
  stage: string | null;
  items: readonly ListItem[];
}
/** An account row plus what its columns sort and filter on (opaque to the screen). */
export type ListItem = Ranked & { row: AccountRow };

export async function readAccountList(db: Db, ws: string, opts: { segmentId?: string | null } = {}): Promise<AccountListData> {
  const { stage, rows } = await ranked(db, ws, opts.segmentId);
  return { stage, items: rows.map((r) => ({ ...r, row: toRow(r, stage) })) };
}

/** Sort and filter a list already read: pure and fast, so a header click responds at once. */
export function viewAccountList(data: AccountListData, opts: { sort?: ListOptions["sort"]; filter?: ListFilter } = {}): { rows: AccountRow[]; total: number } {
  const sort = opts.sort ?? null;
  if (sort && !LIST_SORT_KEYS.includes(sort.key)) throw new Error(`Unknown sort column: ${String(sort.key)}`);
  if (sort && sort.dir !== "asc" && sort.dir !== "desc") throw new Error(`Unknown sort direction: ${String(sort.dir)}`);
  const filtered = opts.filter ? data.items.filter((r) => passes(r, opts.filter!)) : [...data.items];
  if (sort) {
    const sign = sort.dir === "asc" ? 1 : -1;
    // Ties keep rank order in both directions, so a sort is stable and predictable.
    filtered.sort((a, b) => sign * columnCompare(sort.key, a, b, data.stage) || a.rank - b.rank);
  }
  return { rows: filtered.map((r) => r.row), total: filtered.length };
}

/** The account list: rank order by default; any column sorts (asc/desc) and filters. */
export async function listAccounts(db: Db, ws: string, opts: ListOptions = {}): Promise<{ rows: AccountRow[]; total: number }> {
  const sort = opts.sort ?? null;
  if (sort && !LIST_SORT_KEYS.includes(sort.key)) throw new Error(`Unknown sort column: ${String(sort.key)}`);
  return viewAccountList(await readAccountList(db, ws, { segmentId: opts.segmentId }), { sort, filter: opts.filter });
}
