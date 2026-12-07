/**
 * Evidence cards (F-S2-06, F-S2-07, BP-06): one account's cards as the account page shows them,
 * the one draft-input query BP-07 reads (AI-41, D161), and the founder's "Wrong" flag with Undo
 * (CARD.wrong: an evidence_wrong learning event, the criterion becomes unknown, the account is
 * re-tiered).
 *
 * An account's cards are the claims its own criterion checks cite (active rubric), the claims its
 * people were found on, and the claims its newest hypothesis cites; every one is read with the
 * account's workspace, so one account's evidence never shows on another (AI-42).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { retierWith } from "../research/tiers";
import type { Tier } from "../research/schemas";

type Reader = Pick<PgClient, "query">;

export interface EvidenceCardView {
  cardId: string;
  claim: string;
  quote: string;
  url: string;
  publishedAt: string | null;
  ageLabel: string;
  stale: boolean;
  sourceGone: boolean;
  wrong: boolean;
  disconfirming: boolean;
  /** Not shown: the source's host (independent-source count) and the injection mark (D161). */
  host: string;
  injectionSuspected: boolean;
  /** The criterion this card backs, when it backs one. */
  position: number | null;
}

/** People cards count as stale after about six months (AGENTS §3 agent 6). */
const PERSON_CARD_DAYS = 183;

/** "today", "3 days old", "2 weeks old", "4 months old". Whole days, never a negative age. */
export function ageLabel(days: number): string {
  const d = Number.isFinite(days) ? Math.max(0, Math.trunc(days)) : 0;
  if (d === 0) return "today";
  if (d < 14) return d === 1 ? "1 day old" : `${d} days old`;
  if (d < 60) {
    const w = Math.floor(d / 7);
    return w === 1 ? "1 week old" : `${w} weeks old`;
  }
  const m = Math.floor(d / 30);
  return m === 1 ? "1 month old" : `${m} months old`;
}

interface CardRow {
  id: string;
  claim_text: string;
  quote: string;
  url: string;
  host: string;
  published_iso: string | null;
  age_days: number | null;
  stale: boolean;
  source_gone: boolean;
  wrong: boolean;
  disconfirming: boolean;
  injection_suspected: boolean;
  position: number | null;
}

const ISO = `'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'`;

/** Every card of one account, in criterion order then the rest. */
export async function accountCards(db: Reader, ws: string, accountId: string): Promise<EvidenceCardView[]> {
  const r = await db.query<CardRow>(
    `with acct as (
       select a.id, a.workspace_id, w.current_stage from accounts a join workspaces w on w.id = a.workspace_id
        where a.id::text = $2 and a.workspace_id::text = $1
     ),
     rubric_checks as (
       select k.claim_id, c.position, (k.expires_at is not null and k.expires_at < now()) as expired
         from criterion_checks k
         join acct on acct.id = k.account_id
         join icp_criteria c on c.id = k.criterion_id
         join agent_configs g on g.rubric_id = c.rubric_id and g.workspace_id = acct.workspace_id and g.stage = acct.current_stage
        where k.claim_id is not null
          and g.version = (select max(x.version) from agent_configs x where x.workspace_id = acct.workspace_id and x.stage = acct.current_stage)
     ),
     person_claims as (
       select distinct unnest(p.source_claim_ids) as claim_id from people p join acct on acct.id = p.account_id
     ),
     hyp as (
       select h.why_them_claim, h.why_now_claim, h.against_claim from account_hypotheses h join acct on acct.id = h.account_id
        order by h.created_at desc, h.id desc limit 1
     ),
     hyp_claims as (
       select unnest(array[why_them_claim, why_now_claim, against_claim]) as claim_id from hyp
     ),
     ids as (
       select claim_id, min(position) as position, bool_or(expired) as expired, true as on_check from rubric_checks group by claim_id
       union all
       select claim_id, null, false, false from person_claims where claim_id not in (select claim_id from rubric_checks)
       union all
       select claim_id, null, false, false from hyp_claims
        where claim_id is not null and claim_id not in (select claim_id from rubric_checks)
          and claim_id not in (select claim_id from person_claims)
     )
     select e.id, e.claim_text, e.quote, s.url, s.host,
            to_char(coalesce(s.published_at, s.fetched_at) at time zone 'UTC', ${ISO}) as published_iso,
            floor(extract(epoch from (now() - coalesce(s.published_at, s.fetched_at))) / 86400)::int as age_days,
            case when ids.on_check then ids.expired
                 else coalesce(s.published_at, s.fetched_at) < now() - make_interval(days => ${PERSON_CARD_DAYS}) end as stale,
            coalesce(latest.outcome in ('not_found', 'blocked'), false) as source_gone,
            e.flagged_wrong_at is not null as wrong,
            e.disconfirming,
            s.injection_suspected,
            ids.position
       from (select distinct on (claim_id) * from ids order by claim_id, position nulls last) ids
       join evidence_claims e on e.id = ids.claim_id and e.workspace_id::text = $1
       join sources s on s.id = e.source_id and s.workspace_id::text = $1 and s.outcome = 'ok'
       left join lateral (
         select x.outcome from sources x
          where x.workspace_id = s.workspace_id and x.url = s.url
          order by x.fetched_at desc, x.created_at desc
          limit 1
       ) latest on true
      order by ids.position nulls last, e.created_at, e.id`,
    [ws, accountId],
  );
  return r.rows.map((x) => ({
    cardId: x.id,
    claim: x.claim_text,
    quote: x.quote,
    url: x.url,
    publishedAt: x.published_iso,
    ageLabel: ageLabel(Number(x.age_days ?? 0)),
    stale: x.stale === true,
    sourceGone: x.source_gone === true,
    wrong: x.wrong === true,
    disconfirming: x.disconfirming === true,
    host: x.host,
    injectionSuspected: x.injection_suspected === true,
    position: x.position === null ? null : Number(x.position),
  }));
}

/**
 * The one draft-input query (BP-07 reads only this): the account's cards that are fresh, not
 * flagged Wrong, from a source not marked injection_suspected, and still available (D161, AI-41).
 */
export async function draftInputCards(db: Reader, ws: string, accountId: string): Promise<EvidenceCardView[]> {
  const cards = await accountCards(db, ws, accountId);
  return cards.filter((c) => !c.stale && !c.wrong && !c.injectionSuspected && !c.sourceGone);
}

// ---------------------------------------------------------------------------------------
// CARD.wrong: flag and Undo (Owner only, v1, D118).
// ---------------------------------------------------------------------------------------
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FlagInput {
  claimId: string;
  note?: string;
  idempotencyId: string;
}

export interface FlagResult {
  accountId: string;
  tier: Tier;
}

interface ClaimHome {
  accountId: string;
  flagged: boolean;
}

/** The account a claim belongs to in this workspace (a criterion check, else a person card). */
async function claimHome(db: Reader, ws: string, claimId: string): Promise<ClaimHome | null> {
  const r = await db.query<{ account_id: string | null; flagged: boolean }>(
    `select coalesce(
              (select k.account_id from criterion_checks k where k.claim_id = e.id and k.workspace_id = e.workspace_id order by k.created_at limit 1),
              (select p.account_id from people p where e.id = any(p.source_claim_ids) and p.workspace_id = e.workspace_id order by p.created_at limit 1),
              (select h.account_id from account_hypotheses h where e.id in (h.why_them_claim, h.why_now_claim, h.against_claim)
                  and h.workspace_id = e.workspace_id order by h.created_at desc limit 1)
            ) as account_id,
            e.flagged_wrong_at is not null as flagged
       from evidence_claims e where e.id::text = $2 and e.workspace_id::text = $1`,
    [ws, claimId],
  );
  const row = r.rows[0];
  if (!row || !row.account_id) return null;
  return { accountId: row.account_id, flagged: row.flagged === true };
}

function validateFlag(input: unknown): true | string {
  const i = input as Partial<FlagInput> | null;
  if (!i || typeof i.claimId !== "string" || !UUID.test(i.claimId)) return "That card isn't valid.";
  if (i.note !== undefined && i.note !== null) {
    if (typeof i.note !== "string") return "The note isn't valid.";
    if (i.note.trim().length > 1000) return "Keep the note under 1,000 characters.";
  }
  return true;
}

async function stageOf(tx: PgClient, ws: string): Promise<string | null> {
  const r = await tx.query<{ s: string | null }>("select current_stage as s from workspaces where id::text = $1", [ws]);
  return r.rows[0]?.s ?? null;
}

async function logEvent(tx: PgClient, ctx: ActionContext, accountId: string, claimId: string, payload: Record<string, unknown>): Promise<void> {
  await tx.query(
    `insert into events (workspace_id, type, account_id, stage, actor_kind, actor_id, subject, payload, source)
     values ($1, 'evidence_wrong', $2, $3, 'user', $4, $5, $6::jsonb, 'card.wrong')`,
    [ctx.ws, accountId, await stageOf(tx, ctx.ws), ctx.actorId ?? null, claimId, JSON.stringify(payload)],
  );
}

/** "Wrong" on a card: learning event, the criterion becomes unknown, the account is re-tiered. */
export async function flagCardWrong(db: Db, ctx: ActionContext, input: FlagInput): Promise<ActionResult<FlagResult>> {
  const verdict = validateFlag(input);
  if (verdict !== true) return { ok: false, code: "invalid", message: verdict };
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "You don't have permission to do that." };
  const home = await claimHome(db, ctx.ws, input.claimId);
  if (!home) return { ok: false, code: "invalid", message: "We couldn't find that card." };
  const note = input.note?.trim() ? input.note.trim() : null;
  return runAction<FlagResult>(db, ctx, {
    name: "card.wrong",
    idempotencyId: input.idempotencyId,
    input,
    validate: validateFlag,
    subject: input.claimId,
    run: async (tx) => {
      const already = await tx.query<{ f: boolean }>("select flagged_wrong_at is not null as f from evidence_claims where id = $1", [input.claimId]);
      if (already.rows[0]?.f === true) {
        const t = await tx.query<{ tier: Tier | null }>("select tier from accounts where id = $1", [home.accountId]);
        return { accountId: home.accountId, tier: t.rows[0]?.tier ?? "D" };
      }
      await tx.query(
        "update evidence_claims set flagged_wrong_at = now(), flagged_wrong_by = $2, flagged_wrong_note = $3 where id = $1",
        [input.claimId, ctx.actorId ?? null, note],
      );
      const checks = await tx.query<{ id: string; state: string }>(
        "select id, state from criterion_checks where claim_id = $1 and workspace_id::text = $2 and account_id = $3 and state <> 'unknown'",
        [input.claimId, ctx.ws, home.accountId],
      );
      for (const c of checks.rows) await tx.query("update criterion_checks set state = 'unknown' where id = $1", [c.id]);
      const tier = await retierWith(tx, ctx.ws, home.accountId);
      await logEvent(tx, ctx, home.accountId, input.claimId, {
        action: "flag",
        claimId: input.claimId,
        note,
        checks: checks.rows.map((c) => ({ checkId: c.id, previousState: c.state })),
        tier,
      });
      return { accountId: home.accountId, tier };
    },
  });
}

/** Undo of "Wrong": the criterion gets its earlier state back, a new event is added (never deleted). */
export async function undoCardWrong(
  db: Db,
  ctx: ActionContext,
  input: { claimId: string; idempotencyId: string },
): Promise<ActionResult<FlagResult>> {
  const verdict = validateFlag(input);
  if (verdict !== true) return { ok: false, code: "invalid", message: verdict };
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "You don't have permission to do that." };
  const home = await claimHome(db, ctx.ws, input.claimId);
  if (!home) return { ok: false, code: "invalid", message: "We couldn't find that card." };
  return runAction<FlagResult>(db, ctx, {
    name: "card.wrong.undo",
    idempotencyId: input.idempotencyId,
    input,
    validate: validateFlag,
    subject: input.claimId,
    run: async (tx) => {
      const last = await tx.query<{ payload: { action?: string; checks?: { checkId: string; previousState: string }[] } }>(
        `select payload from events
          where workspace_id::text = $1 and type = 'evidence_wrong' and subject = $2
          order by seq desc limit 1`,
        [ctx.ws, input.claimId],
      );
      const flag = last.rows[0]?.payload;
      const flagged = await tx.query<{ f: boolean }>("select flagged_wrong_at is not null as f from evidence_claims where id = $1", [input.claimId]);
      if (!flag || flag.action !== "flag" || flagged.rows[0]?.f !== true) {
        const t = await tx.query<{ tier: Tier | null }>("select tier from accounts where id = $1", [home.accountId]);
        return { accountId: home.accountId, tier: t.rows[0]?.tier ?? "D" };
      }
      await tx.query("update evidence_claims set flagged_wrong_at = null, flagged_wrong_by = null, flagged_wrong_note = null where id = $1", [input.claimId]);
      for (const c of flag.checks ?? []) {
        if (c.previousState !== "met" && c.previousState !== "not_met") continue;
        // Only a check still on this card and still unknown is put back (a later re-check wins).
        await tx.query("update criterion_checks set state = $2 where id::text = $1 and claim_id = $3 and state = 'unknown'", [
          c.checkId,
          c.previousState,
          input.claimId,
        ]);
      }
      const tier = await retierWith(tx, ctx.ws, home.accountId);
      await logEvent(tx, ctx, home.accountId, input.claimId, { action: "undo", claimId: input.claimId, tier });
      return { accountId: home.accountId, tier };
    },
  });
}
