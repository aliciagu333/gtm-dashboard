// BP-25 part 2 (F-S2-21, D583): "What argues against" on the card before approval. The Owner
// either points at a disconfirming evidence card (DISCONF.set, against_claim) or marks "None
// found" (DISCONF.none, against_none_found), which needs the researcher's 2 logged
// counter-evidence searches (accounts.counter_searches, AGENTS agent 3) or a founder note.
// Without either the database refuses awaiting_owner and every approval (migration v74); the
// card shows "One more answer needed". Every write goes through the action wrapper (audit row).
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";

export const ONE_MORE_ANSWER = "One more answer needed";
export const MIN_COUNTER_SEARCHES = 2;
const NOTE_MAX = 1000;

export const DISCONF_MESSAGES = {
  counter_searches_missing: "Research hasn't run 2 searches for evidence against this account yet. Add a note saying what you checked.",
  not_found: "That account or evidence card no longer exists.",
  note_too_long: `Keep the note under ${NOTE_MAX} characters.`,
  saved_against: "Saved what argues against.",
  saved_none: "Saved: none found.",
  text_missing: "Write what argues against this account, or pick None found.",
  text_too_long: "Keep it under 1000 characters.",
} as const;

export type DisconfirmResult = ActionResult<{ message: string }> | { ok: false; code: "counter_searches_missing" | "not_found"; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PLACEHOLDER_SENTENCE = "Research for this account is still being written up.";

class Missing extends Error {}

/** The latest card's id, or a new card holding only the answer (the writer carries it forward). */
async function latestCard(tx: Pick<PgClient, "query">, ws: string, accountId: string): Promise<string> {
  const a = await tx.query("select 1 from accounts where id = $1 and workspace_id = $2", [accountId, ws]);
  if (a.rows.length === 0) throw new Missing();
  const h = await tx.query<{ id: string }>(
    "select id from account_hypotheses where account_id = $1 and workspace_id = $2 order by created_at desc, id desc limit 1",
    [accountId, ws],
  );
  if (h.rows[0]) return h.rows[0].id;
  const ins = await tx.query<{ id: string }>("insert into account_hypotheses (workspace_id, account_id, sentence) values ($1, $2, $3) returning id", [
    ws,
    accountId,
    PLACEHOLDER_SENTENCE,
  ]);
  return ins.rows[0].id;
}

/** DISCONF.set: a disconfirming evidence card of this account's workspace becomes What argues against. */
export async function setAgainst(db: Db, ctx: ActionContext, input: { accountId: string; claimId: string; idempotencyId: string }): Promise<DisconfirmResult> {
  if (!UUID.test(String(input?.accountId)) || !UUID.test(String(input?.claimId))) return { ok: false, code: "not_found", message: DISCONF_MESSAGES.not_found };
  try {
    return await runAction(db, ctx, {
      name: "account.disconfirm.set",
      idempotencyId: input.idempotencyId,
      subject: `account:${input.accountId}`,
      input: { claimId: input.claimId },
      run: async (tx) => {
        // Only a card that cites a stored source (never free text) can argue against.
        const c = await tx.query("select 1 from evidence_claims where id = $1 and workspace_id = $2 and source_id is not null", [input.claimId, ctx.ws]);
        if (c.rows.length === 0) throw new Missing();
        const id = await latestCard(tx, ctx.ws, input.accountId);
        await tx.query(
          "update account_hypotheses set against_claim = $2, against_none_found = false, against_none_note = null, updated_at = now() where id = $1",
          [id, input.claimId],
        );
        return { message: DISCONF_MESSAGES.saved_against };
      },
    });
  } catch (e) {
    if (e instanceof Missing) return { ok: false, code: "not_found", message: DISCONF_MESSAGES.not_found };
    throw e;
  }
}

const AGAINST_HOST = "founder-input.invalid";
const TEXT_MAX = 1000;

/**
 * DISCONF.set with the founder's own words: the text becomes founder evidence (a sources row with
 * provenance founder_input at the reserved never-resolving host, as founder imports are, D580) and
 * a disconfirming card citing it, which then becomes What argues against. Founder input is trusted
 * (it never passes through the quarantined extractor, which is for fetched pages).
 */
export async function writeAgainst(db: Db, ctx: ActionContext, input: { accountId: string; text: string; idempotencyId: string; nowMs: number }): Promise<DisconfirmResult> {
  if (!UUID.test(String(input?.accountId))) return { ok: false, code: "not_found", message: DISCONF_MESSAGES.not_found };
  const text = typeof input.text === "string" ? input.text.replace(/\s+/g, " ").trim() : "";
  if (text === "") return { ok: false, code: "invalid", message: DISCONF_MESSAGES.text_missing };
  if (text.length > TEXT_MAX) return { ok: false, code: "invalid", message: DISCONF_MESSAGES.text_too_long };
  try {
    return await runAction(db, ctx, {
      name: "account.disconfirm.set",
      idempotencyId: input.idempotencyId,
      subject: `account:${input.accountId}`,
      input: { written: true },
      run: async (tx) => {
        const a = await tx.query<{ d: string }>("select domain_norm as d from accounts where id = $1 and workspace_id = $2", [input.accountId, ctx.ws]);
        if (!a.rows[0]) throw new Missing();
        const src = await tx.query<{ id: string }>(
          `insert into sources (workspace_id, url, host, publisher, kind, provenance, outcome, media_type, snapshot_text,
                                content_hash, size_bytes, lang, truncated, fetched_at)
           values ($1, $2, $3, 'founder', 'founder_input', 'founder_input', 'ok', 'text/plain', $4,
                   'sha256-' || encode(sha256(convert_to($4, 'UTF8')), 'hex'), octet_length($4), null, false, to_timestamp($5::double precision / 1000.0))
           returning id`,
          [ctx.ws, `https://${AGAINST_HOST}/against/${input.accountId}/${crypto.randomUUID()}`, AGAINST_HOST, text, input.nowMs],
        );
        // A card quote is at most 14 words (BP-03c); the full text stays in the source.
        const quote = text.split(" ").slice(0, 14).join(" ");
        const claim = await tx.query<{ id: string }>(
          `insert into evidence_claims (workspace_id, subject, claim_text, quote, source_id, stated_or_inferred, disconfirming, excerpt_found, quote_start, quote_end, checked_at)
           values ($1, $2, $3, $4, $5, 'stated', true, true, 0, $6, to_timestamp($7::double precision / 1000.0)) returning id`,
          [ctx.ws, a.rows[0].d, text, quote, src.rows[0].id, quote.length, input.nowMs],
        );
        const id = await latestCard(tx, ctx.ws, input.accountId);
        await tx.query(
          "update account_hypotheses set against_claim = $2, against_none_found = false, against_none_note = null, updated_at = now() where id = $1",
          [id, claim.rows[0].id],
        );
        return { message: DISCONF_MESSAGES.saved_against };
      },
    });
  } catch (e) {
    if (e instanceof Missing) return { ok: false, code: "not_found", message: DISCONF_MESSAGES.not_found };
    throw e;
  }
}

/** DISCONF.none: "None found", with the researcher's 2 counter-searches or the founder's note. */
export async function markNoneFound(db: Db, ctx: ActionContext, input: { accountId: string; note?: string | null; idempotencyId: string }): Promise<DisconfirmResult> {
  if (!UUID.test(String(input?.accountId))) return { ok: false, code: "not_found", message: DISCONF_MESSAGES.not_found };
  const note = typeof input.note === "string" && input.note.trim() !== "" ? input.note.trim() : null;
  if (note !== null && note.length > NOTE_MAX) return { ok: false, code: "invalid", message: DISCONF_MESSAGES.note_too_long };
  const searches = await counterSearches(db, ctx.ws, input.accountId);
  if (searches === null) return { ok: false, code: "not_found", message: DISCONF_MESSAGES.not_found };
  if (note === null && searches < MIN_COUNTER_SEARCHES) return { ok: false, code: "counter_searches_missing", message: DISCONF_MESSAGES.counter_searches_missing };
  try {
    return await runAction(db, ctx, {
      name: "account.disconfirm.none",
      idempotencyId: input.idempotencyId,
      subject: `account:${input.accountId}`,
      input: { note: note !== null, searches },
      run: async (tx) => {
        const id = await latestCard(tx, ctx.ws, input.accountId);
        await tx.query(
          "update account_hypotheses set against_claim = null, against_none_found = true, against_none_note = $2, updated_at = now() where id = $1",
          [id, note],
        );
        return { message: DISCONF_MESSAGES.saved_none };
      },
    });
  } catch (e) {
    if (e instanceof Missing) return { ok: false, code: "not_found", message: DISCONF_MESSAGES.not_found };
    throw e;
  }
}

async function counterSearches(db: Pick<PgClient, "query">, ws: string, accountId: string): Promise<number | null> {
  const r = await db.query<{ n: number }>("select counter_searches as n from accounts where id = $1 and workspace_id = $2", [accountId, ws]);
  return r.rows[0] ? Number(r.rows[0].n) : null;
}

export interface AgainstView {
  answered: boolean;
  /** "One more answer needed" while neither answer is on the card, else null. */
  needed: string | null;
  claim: { id: string; quote: string | null; url: string | null } | null;
  noneFound: boolean;
  note: string | null;
  counterSearches: number;
  /** None found can be saved without a note. */
  noneFoundWithoutNote: boolean;
  /** Disconfirming cards the Owner can pick for What argues against. */
  candidates: { id: string; quote: string | null; url: string | null }[];
}

/** What the account page shows in the What argues against row. Read-only. */
export async function readAgainst(db: Pick<PgClient, "query">, ws: string, accountId: string): Promise<AgainstView> {
  const h = await db.query<{ against_claim: string | null; f: boolean; note: string | null; quote: string | null; url: string | null }>(
    `select h.against_claim, h.against_none_found as f, h.against_none_note as note, e.quote, s.url
       from account_hypotheses h
       left join evidence_claims e on e.id = h.against_claim
       left join sources s on s.id = e.source_id
      where h.account_id = $1 and h.workspace_id = $2 order by h.created_at desc, h.id desc limit 1`,
    [accountId, ws],
  );
  const row = h.rows[0];
  const n = (await counterSearches(db, ws, accountId)) ?? 0;
  const dom = await db.query<{ d: string }>("select domain_norm as d from accounts where id = $1 and workspace_id = $2", [accountId, ws]);
  const cands = dom.rows[0]
    ? await db.query<{ id: string; quote: string | null; url: string | null }>(
        `select e.id, e.quote, s.url from evidence_claims e join sources s on s.id = e.source_id
          where e.workspace_id = $1 and e.disconfirming and lower(e.subject) = lower($2) and e.flagged_wrong_at is null
          order by e.checked_at desc nulls last, e.id limit 20`,
        [ws, dom.rows[0].d],
      )
    : { rows: [] };
  const answered = !!row && (row.against_claim !== null || !!row.f);
  return {
    answered,
    needed: answered ? null : ONE_MORE_ANSWER,
    claim: row?.against_claim ? { id: row.against_claim, quote: row.quote, url: row.url } : null,
    noneFound: !!row?.f,
    note: row?.note ?? null,
    counterSearches: n,
    noneFoundWithoutNote: n >= MIN_COUNTER_SEARCHES,
    candidates: cands.rows,
  };
}
