/**
 * The sources and evidence store (DATA_MODEL §3b, D159; GC-F4, GC-G1, AI-39, WEB-20, WEB-32).
 *
 *  - storeSource: one fetched page (or founder input) becomes one `sources` row with its frozen
 *    snapshot, hash, size, language and outcome, whatever the outcome, so a "couldn't read"
 *    page is still logged with its reason. LinkedIn is refused before anything is written.
 *  - storeClaim: a fact cites a URL that must already be a stored source of this workspace
 *    (AI-39; a search result alone is not a source, WEB-20). Nothing is stored from a page that
 *    couldn't be read. The quote checker runs against the stored snapshot and alone sets
 *    excerpt_found and the offsets; a fact whose quote isn't there is kept, but unverified.
 *  - isClaimVerified: the predicate later prompts use before a fact may be cited (BP-07 checks
 *    it before a draft can be queued, D159).
 *  - reverifyClaim: re-checks a claim against its own stored snapshot; it never fetches.
 *  - createSourceReader: the CT-1 research contract's SourceReader (D184).
 * Writes go through db.writeInfra (agent bookkeeping, as the run log does), not a founder action.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import type { FetchProvenance, PageOutcome, SourceReader, SourceView } from "../contracts/research";
import { QX_FIELD_SETS } from "../contracts/qx";
import { checkQuote, quoteBounds } from "../compliance/quote-checker";
import { hostOf, isBlockedUrl } from "./denylist";
import { classifyPage, classifyFetchError } from "./page-outcome";
import { capSnapshot, contentHash, detectLang, sizeBytes } from "./snapshot";

export interface StoreSourceInput {
  ws: string;
  url: string;
  provenance: FetchProvenance;
  /** The document's media type as received (web fetch gives text/plain for HTML pages). */
  mediaType: string | null;
  /** The page text, or null when the fetch failed. */
  text: string | null;
  title?: string | null;
  /** When the page was retrieved: an ISO instant, or epoch ms from the clock. */
  fetchedAt: string | number;
  /** A web fetch tool error code (or our own failure code) instead of text. */
  errorCode?: string | null;
  runId?: string | null;
}

export type StoreSourceResult =
  | { ok: true; sourceId: string; outcome: PageOutcome }
  | { ok: false; code: "linkedin" | "invalid"; message: string };

export interface StoreClaimInput {
  ws: string;
  /** The source URL the fact cites; it must be a source this workspace already stored. */
  url: string;
  subject: string;
  claimText: string;
  quote: string;
  statedOrInferred: "stated" | "inferred";
  /** A QX field name (D161): must be in the QX field set for the source's kind (BP-03c). */
  field?: string | null;
}

export type StoreClaimResult =
  | { ok: true; claimId: string; verified: boolean }
  | { ok: false; code: "unknown_source" | "source_unreadable" | "invalid"; message: string };

const MESSAGES = {
  linkedin: "LinkedIn pages are never used as a source.",
  invalid_url: "That address isn't a web page address.",
  unknown_source: "That fact cites a page that was never fetched, so it can't be used.",
  source_unreadable: "The page couldn't be read, so no fact is taken from it.",
  too_short: "The quote is too short to show anything (it needs 8 words or 40 characters).",
  too_long: "The quote is longer than 14 words.",
  empty: "The quote is empty.",
  claim_empty: "The fact needs a subject and a short statement.",
  field_not_allowed: "That kind of fact can't come from this kind of page.",
};

function kindFor(host: string): string {
  return host === "github.com" || host === "githubusercontent.com" ? "github" : "web_page";
}

export async function storeSource(db: Db, input: StoreSourceInput): Promise<StoreSourceResult> {
  if (isBlockedUrl(input.url)) {
    const host = hostOf(input.url);
    return host === null
      ? { ok: false, code: "invalid", message: MESSAGES.invalid_url }
      : { ok: false, code: "linkedin", message: MESSAGES.linkedin };
  }
  const host = hostOf(input.url) as string;

  let outcome: PageOutcome;
  let reason: string | null;
  let snapshot: string | null = null;
  let truncated = false;
  let size: number | null = null;
  let hash: string | null = null;
  let lang: string | null = null;

  if (input.errorCode || input.text === null) {
    ({ outcome, reason } = classifyFetchError(input.errorCode ?? "no_content"));
  } else {
    ({ outcome, reason } = classifyPage({ text: input.text, title: input.title, mediaType: input.mediaType }));
    size = sizeBytes(input.text);
    const capped = capSnapshot(input.text);
    snapshot = capped.text;
    truncated = capped.truncated;
    hash = await contentHash(snapshot);
    lang = detectLang(snapshot);
  }

  const id = crypto.randomUUID();
  await db.writeInfra(`source.store:${id}`, async (tx: PgClient) => {
    await tx.query(
      `insert into sources
         (id, workspace_id, url, host, kind, provenance, outcome, outcome_reason, media_type,
          snapshot_text, content_hash, size_bytes, lang, truncated, run_id, fetched_at)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,
               coalesce($16::timestamptz, to_timestamp($17::double precision / 1000.0)))`,
      [
        id, input.ws, input.url, host, kindFor(host), input.provenance, outcome, reason, input.mediaType,
        snapshot, hash, size, lang, truncated, input.runId ?? null,
        typeof input.fetchedAt === "string" ? input.fetchedAt : null,
        typeof input.fetchedAt === "number" ? input.fetchedAt : null,
      ],
    );
  });
  return { ok: true, sourceId: id, outcome };
}

interface SourceRow {
  id: string;
  outcome: PageOutcome;
  snapshot_text: string | null;
  media_type: string | null;
  kind: string;
}

export async function storeClaim(db: Db, input: StoreClaimInput): Promise<StoreClaimResult> {
  if (!input.subject.trim() || !input.claimText.trim()) return { ok: false, code: "invalid", message: MESSAGES.claim_empty };
  const bounds = quoteBounds(input.quote);
  if (bounds !== "ok") return { ok: false, code: "invalid", message: MESSAGES[bounds] };
  if (isBlockedUrl(input.url)) return { ok: false, code: "unknown_source", message: MESSAGES.unknown_source };

  // The newest stored snapshot of exactly this URL in this workspace (AI-39, WEB-20).
  const found = await db.query<SourceRow>(
    `select id, outcome, snapshot_text, media_type, kind from sources
      where workspace_id = $1 and url = $2 order by fetched_at desc, created_at desc limit 1`,
    [input.ws, input.url],
  );
  const src = found.rows[0];
  if (!src) return { ok: false, code: "unknown_source", message: MESSAGES.unknown_source };
  if (src.outcome !== "ok" || src.snapshot_text === null) {
    return { ok: false, code: "source_unreadable", message: MESSAGES.source_unreadable };
  }

  // D161: a QX field must belong to the field set of the source's kind (App check).
  const field = input.field ?? null;
  if (field !== null && !(QX_FIELD_SETS as Record<string, readonly string[] | undefined>)[src.kind]?.includes(field)) {
    return { ok: false, code: "invalid", message: MESSAGES.field_not_allowed };
  }

  const check = checkQuote({ quote: input.quote, snapshot: src.snapshot_text, mediaType: src.media_type });
  const id = crypto.randomUUID();
  await db.writeInfra(`claim.store:${id}`, async (tx: PgClient) => {
    await tx.query(
      `insert into evidence_claims
         (id, workspace_id, subject, claim_text, quote, source_id, stated_or_inferred,
          excerpt_found, quote_start, quote_end, dom_region, checked_at, field)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, now(), $12)`,
      [
        id, input.ws, input.subject.trim(), input.claimText.trim(), input.quote.trim(), src.id, input.statedOrInferred,
        check.ok, check.ok ? check.start : null, check.ok ? check.end : null, check.region, field,
      ],
    );
  });
  return { ok: true, claimId: id, verified: check.ok };
}

/** True only when the claim's quote was found on its source's stored, readable snapshot (GC-F4). */
export async function isClaimVerified(db: Db, claimId: string): Promise<boolean> {
  const r = await db.query<{ v: boolean }>(
    `select (c.excerpt_found and s.outcome = 'ok' and c.flagged_wrong_at is null) as v
       from evidence_claims c join sources s on s.id = c.source_id where c.id = $1`,
    [claimId],
  );
  return r.rows[0]?.v === true;
}

export interface Reverification {
  verified: boolean;
  contentHash: string | null;
}

/** Re-check a claim against the snapshot it was stored with (WEB-32). Never fetches. */
export async function reverifyClaim(db: Db, claimId: string): Promise<Reverification> {
  const r = await db.query<{ quote: string; snapshot_text: string | null; media_type: string | null; outcome: string; content_hash: string | null }>(
    `select c.quote, s.snapshot_text, s.media_type, s.outcome, s.content_hash
       from evidence_claims c join sources s on s.id = c.source_id where c.id = $1`,
    [claimId],
  );
  const row = r.rows[0];
  if (!row) return { verified: false, contentHash: null };
  const verified =
    row.outcome === "ok" && row.snapshot_text !== null && checkQuote({ quote: row.quote, snapshot: row.snapshot_text, mediaType: row.media_type }).ok;
  return { verified, contentHash: row.content_hash };
}

/** The CT-1 SourceReader over this workspace's sources (D184). */
export function createSourceReader(db: Db, ws: string): SourceReader {
  return {
    async get(sourceId: string): Promise<SourceView | null> {
      if (!/^[0-9a-f-]{36}$/i.test(sourceId)) return null;
      const r = await db.query<{
        id: string;
        url: string;
        host: string;
        provenance: FetchProvenance;
        outcome: PageOutcome;
        outcome_reason: string | null;
        media_type: string | null;
        snapshot_text: string | null;
        fetched_at: string | Date;
      }>(
        `select id, url, host, provenance, outcome, outcome_reason, media_type, snapshot_text, fetched_at
           from sources where id = $1 and workspace_id = $2`,
        [sourceId, ws],
      );
      const row = r.rows[0];
      if (!row) return null;
      const fetchedAt = row.fetched_at instanceof Date ? row.fetched_at.toISOString() : String(row.fetched_at);
      return {
        id: row.id,
        url: row.url,
        host: row.host,
        provenance: row.provenance,
        outcome: row.outcome,
        outcomeReason: row.outcome_reason,
        mediaType: row.media_type,
        snapshotText: row.snapshot_text,
        fetchedAt,
      };
    },
  };
}
