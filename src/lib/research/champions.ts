/**
 * The champion graph from the founder's own data (F-S2-19, BP-25, D580, D584). Known champions
 * are the people in the founder's users or wins imports. A move is found three ways, and each
 * cites its source (never LinkedIn: `sources` refuses it):
 *  - import: a later import names the same person at a new company domain;
 *  - bounce: the same, when the person's old address hard-bounced (BP-13 suppression reason
 *    hard_bounce) before the new-domain sign-up;
 *  - page: a team page or press article, read only through the quarantined extractor, names a
 *    known champion at another company.
 * The founder confirms or dismisses each move (CHAMP.review, Owner action). Confirming finds or
 * creates the one account for to_domain and, when that account meets ICP gate criteria 1–3,
 * sets top_priority_reason = 'champion_move' (ranked above tier A in Accounts and Today).
 * Nothing here creates a `people` row (D580).
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import type { Quarantine } from "../contracts/qx";
import type { SourceReader } from "../contracts/research";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import { readFounderRows, type FounderRow } from "../imports/founder";
import { bulkHasher, domainHash } from "../suppression/hash";
import { normalizeDomain } from "./domain";
import { isBlockedUrl } from "./denylist";

export type DetectedBy = "import" | "bounce" | "page";

export interface ChampionMove {
  moveId: string;
  personName: string;
  fromDomain: string | null;
  toDomain: string;
  detectedBy: DetectedBy;
  sourceId: string;
}

export const CHAMPION_MESSAGES = {
  move: "That move was already confirmed or dismissed, or isn't in your list.",
  source: "This move has no source to show, so it can't be confirmed.",
  suppressed: "That company is on your do-not-contact list.",
} as const;

const CHAMPION_KINDS = new Set(["users", "wins"]);
const nameKey = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();

interface NewMove {
  personName: string;
  emailHash: string | null;
  fromDomain: string | null;
  toDomain: string;
  detectedBy: DetectedBy;
  sourceId: string;
}

/** Inserts the moves not already recorded (same person, same new domain), with one system audit row each. */
async function recordMoves(db: Db, ws: string, label: string, moves: NewMove[]): Promise<ChampionMove[]> {
  if (moves.length === 0) return [];
  const r = await db.writeInfra(`champion.detect:${label}:${crypto.randomUUID()}`, async (tx: PgClient) => {
    const out: ChampionMove[] = [];
    for (const m of moves) {
      const seen = await tx.query(
        "select 1 from champion_moves where workspace_id = $1 and lower(person_name) = $2 and to_domain = $3 limit 1",
        [ws, nameKey(m.personName), m.toDomain],
      );
      if (seen.rows.length > 0) continue;
      const ins = await tx.query<{ id: string }>(
        `insert into champion_moves (workspace_id, person_name, person_email_hash, from_domain, to_domain, source_id, detected_by)
         values ($1, $2, $3, $4, $5, $6, $7) returning id`,
        [ws, m.personName, m.emailHash, m.fromDomain, m.toDomain, m.sourceId, m.detectedBy],
      );
      const id = ins.rows[0].id;
      await tx.query("select audit_append($1, 'system', null, 'champion.detected', $2, $3::jsonb)", [
        ws,
        id,
        JSON.stringify({ detected_by: m.detectedBy, to_domain: m.toDomain }),
      ]);
      out.push({ moveId: id, personName: m.personName, fromDomain: m.fromDomain, toDomain: m.toDomain, detectedBy: m.detectedBy, sourceId: m.sourceId });
    }
    return out;
  });
  return r.result ?? [];
}

/** The newest domain each known champion had, from users and wins imports up to `upTo` rows. */
function championsOf(rows: FounderRow[]): Map<string, FounderRow> {
  const out = new Map<string, FounderRow>();
  for (const r of rows) if (CHAMPION_KINDS.has(r.kind)) out.set(nameKey(r.name), r);
  return out;
}

/**
 * Moves found in the founder's own imports: a known champion named again in a later import at
 * a new company domain. Re-running adds nothing (a move is recorded once per person and domain).
 */
export async function detectChampionMoves(db: Db, ws: string, _opts: { nowMs: number }): Promise<ChampionMove[]> {
  const rows = await readFounderRows(db, ws);
  const known = new Map<string, FounderRow>();
  const found: { champion: FounderRow; later: FounderRow }[] = [];
  for (const r of rows) {
    const k = nameKey(r.name);
    const champ = known.get(k);
    if (champ && champ.importId !== r.importId && champ.domain !== r.domain) found.push({ champion: champ, later: r });
    if (CHAMPION_KINDS.has(r.kind)) known.set(k, r);
  }
  if (found.length === 0) return [];

  const h = await bulkHasher(db);
  const moves: NewMove[] = [];
  for (const { champion, later } of found) {
    const oldHash = await h.email(champion.email);
    const newHash = await h.email(later.email);
    // A new address suppressed since it was imported is never the start of anything (D580).
    const sup = await db.query<{ s: boolean }>("select is_suppressed($1, $2) or is_suppressed(null, $3) as s", [
      newHash,
      await h.domain(later.email.split("@")[1] ?? later.domain),
      await h.domain(later.domain),
    ]);
    if (sup.rows[0]?.s === true) continue;
    const bounced = await db.query("select 1 from suppression_global where email_hash = $1 and reason = 'hard_bounce' limit 1", [oldHash]);
    moves.push({
      personName: later.name,
      emailHash: newHash,
      fromDomain: champion.domain,
      toDomain: later.domain,
      detectedBy: bounced.rows.length > 0 ? "bounce" : "import",
      sourceId: later.sourceId,
    });
  }
  return recordMoves(db, ws, "import", moves);
}

/**
 * Moves named on a stored page (team page, press), read only through the quarantined
 * extractor: a person_name fact whose value is a known champion and whose quote is in the
 * stored snapshot, at a company domain other than the champion's.
 */
export async function detectMovesFromPage(
  db: Db,
  deps: { qx: Quarantine; sources: SourceReader },
  input: { ws: string; sourceId: string; nowMs: number },
): Promise<ChampionMove[]> {
  const own = await db.query<{ id: string }>("select id from sources where id::text = $1 and workspace_id = $2", [input.sourceId, input.ws]);
  if (!own.rows[0]) return [];
  const view = await deps.sources.get(input.sourceId);
  if (!view || view.outcome !== "ok" || view.snapshotText === null || isBlockedUrl(view.url)) return [];
  const res = await deps.qx.extract({ kind: "web_page", text: view.snapshotText, mediaType: "text/plain", url: view.url });
  if (!res.ok || res.output.injection_suspected) return [];
  const toDomain = normalizeDomain(res.output.company_domain ?? view.host);
  if (toDomain === null || isBlockedUrl(`https://${toDomain}/`)) return [];
  const suppressed = await db.query<{ s: boolean }>("select is_suppressed(null, $1) as s", [await domainHash(db, toDomain)]);
  if (suppressed.rows[0]?.s === true) return [];

  const champions = championsOf(await readFounderRows(db, input.ws));
  const moves: NewMove[] = [];
  const named = new Set<string>();
  for (const f of res.output.facts) {
    if (f.field !== "person_name") continue;
    const champ = champions.get(nameKey(f.value));
    if (!champ || named.has(nameKey(f.value))) continue;
    // The quote must be on the stored page (nothing invented by the extractor).
    if (!f.quote || !view.snapshotText.includes(f.quote)) continue;
    if (champ.domain === toDomain) continue;
    named.add(nameKey(f.value));
    moves.push({ personName: champ.name, emailHash: null, fromDomain: champ.domain, toDomain, detectedBy: "page", sourceId: input.sourceId });
  }
  return recordMoves(db, input.ws, "page", moves);
}

// ---------------------------------------------------------------------------------------
// Confirm and dismiss (CHAMP.review, Owner)
// ---------------------------------------------------------------------------------------

interface MoveRow {
  id: string;
  status: string;
  to_domain: string;
  source_ok: boolean;
}

async function openMove(db: Db, ws: string, moveId: string): Promise<MoveRow | null> {
  const r = await db.query<MoveRow>(
    `select m.id, m.status, m.to_domain, (s.id is not null and s.url is not null) as source_ok
       from champion_moves m left join sources s on s.id = m.source_id
      where m.id::text = $1 and m.workspace_id = $2`,
    [moveId, ws],
  );
  return r.rows[0] ?? null;
}

/** ICP gate criteria 1–3 of the current stage's active rubric met (and no disqualifier). */
async function gateMet(tx: PgClient, ws: string, accountId: string): Promise<boolean> {
  const r = await tx.query<{ met: number; total: number; dq: boolean }>(
    `with active as (
       select c.position
         from agent_configs g
         join workspaces w on w.id = g.workspace_id and w.current_stage = g.stage
         join icp_criteria c on c.rubric_id = g.rubric_id
        where g.workspace_id = $1 and c.position between 1 and 3
          and g.version = (select max(x.version) from agent_configs x where x.workspace_id = g.workspace_id and x.stage = g.stage)
     ),
     latest as (
       select distinct on (c.position) c.position, k.state, k.claim_id, k.expires_at
         from criterion_checks k
         join icp_criteria c on c.id = k.criterion_id
         join icp_rubrics r on r.id = c.rubric_id
         join workspaces w on w.id = k.workspace_id and w.current_stage = r.stage
        where k.account_id = $2 and c.position between 1 and 3
        order by c.position, k.checked_at desc, k.updated_at desc
     )
     select (count(*) filter (where l.state = 'met' and l.claim_id is not null and l.expires_at > now()))::int as met,
            count(*)::int as total,
            (select disqualifier is not null from accounts where id = $2) as dq
       from active a left join latest l on l.position = a.position`,
    [ws, accountId],
  );
  const x = r.rows[0];
  return !!x && Number(x.total) === 3 && Number(x.met) === 3 && x.dq !== true;
}

function nameFromDomain(domain: string): string {
  const label = domain.split(".")[0] ?? domain;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export async function confirmMove(
  db: Db,
  ctx: ActionContext,
  input: { moveId: string; idempotencyId: string; nowMs: number },
): Promise<ActionResult<{ accountId: string; topPriority: boolean }>> {
  const move = await openMove(db, ctx.ws, input.moveId);
  if (!move || move.status !== "new") return { ok: false, code: "invalid", message: CHAMPION_MESSAGES.move };
  if (!move.source_ok) return { ok: false, code: "invalid", message: CHAMPION_MESSAGES.source };
  const hash = await domainHash(db, move.to_domain);
  const sup = await db.query<{ s: boolean }>("select is_suppressed(null, $1) as s", [hash]);
  if (sup.rows[0]?.s !== false) return { ok: false, code: "invalid", message: CHAMPION_MESSAGES.suppressed };

  return runAction(db, ctx, {
    name: "champion.confirm",
    idempotencyId: input.idempotencyId,
    input,
    subject: input.moveId,
    run: async (tx) => {
      const claimed = await tx.query<{ id: string }>(
        "update champion_moves set status = 'confirmed', decided_at = to_timestamp($3::double precision / 1000.0) where id = $1 and workspace_id = $2 and status = 'new' returning id",
        [move.id, ctx.ws, input.nowMs],
      );
      if (claimed.rows.length === 0) throw new Error(CHAMPION_MESSAGES.move);
      // One account per domain, however many moves (the declared unique key).
      await tx.query(
        `insert into accounts (workspace_id, domain_norm, domain_hash, name) values ($1, $2, $3, $4)
         on conflict (workspace_id, domain_norm) do nothing`,
        [ctx.ws, move.to_domain, hash, nameFromDomain(move.to_domain)],
      );
      const acct = await tx.query<{ id: string }>("select id from accounts where workspace_id = $1 and domain_norm = $2", [ctx.ws, move.to_domain]);
      const accountId = acct.rows[0].id;
      await tx.query("update champion_moves set account_id = $2 where id = $1", [move.id, accountId]);
      let topPriority = false;
      if (await gateMet(tx, ctx.ws, accountId)) {
        await tx.query(
          `update accounts set top_priority_reason = coalesce(top_priority_reason, 'champion_move'),
                  top_priority_at = coalesce(top_priority_at, to_timestamp($2::double precision / 1000.0))
            where id = $1`,
          [accountId, input.nowMs],
        );
        topPriority = true;
      }
      return { accountId, topPriority };
    },
  });
}

export async function dismissMove(
  db: Db,
  ctx: ActionContext,
  input: { moveId: string; idempotencyId: string },
): Promise<ActionResult<{ moveId: string }>> {
  const move = await openMove(db, ctx.ws, input.moveId);
  if (!move || move.status !== "new") return { ok: false, code: "invalid", message: CHAMPION_MESSAGES.move };
  return runAction(db, ctx, {
    name: "champion.dismiss",
    idempotencyId: input.idempotencyId,
    input,
    subject: input.moveId,
    run: async (tx) => {
      const r = await tx.query(
        "update champion_moves set status = 'dismissed', decided_at = now() where id = $1 and workspace_id = $2 and status = 'new' returning id",
        [move.id, ctx.ws],
      );
      if (r.rows.length === 0) throw new Error(CHAMPION_MESSAGES.move);
      return { moveId: move.id };
    },
  });
}
