// BP-05a test support (tests-ahead draft). Builds the state the research engine reads:
// a stage (BP-04b), step 0, accounts, sources + evidence claims (BP-03b tables, DATA_MODEL §3b,
// D159) and criterion checks; and in-memory fakes of the CT-1 research client and QX whose
// sources are real `sources` rows, so evidence foreign keys hold.
// Dates for anything the `account_fit` view reads are relative to the real clock (the view uses
// the database's now()); agent runs take an explicit fixed instant.
import type { Db } from "./db";
import type { ActionContext } from "../../src/lib/db/action";
import type { CompanyStage } from "../../src/lib/contracts/stage-config";
import type { FetchResult, PageOutcome, ResearchClient, SearchHit, SearchResult, SourceReader, SourceView } from "../../src/lib/contracts/research";
import type { Quarantine, QxFact, QxInput, QxResult } from "../../src/lib/contracts/qx";
import { nowMs } from "../../src/lib/clock";
import { pickTraction } from "../../src/lib/stage/actions";
import { saveHypothesis, addStep0Customer, confirmPattern } from "../../src/lib/research/step0";

export const DAY = 86_400_000;
/** A realistic fixed instant for agent runs (D153, D154). */
export const NOW = Date.parse("2026-12-06T12:00:00.000Z");
/** Epoch ms -> ISO-8601 UTC without `new Date` (banned outside src/lib/clock, CC-25). */
export function isoAt(ms: number): string {
  const days = Math.floor(ms / DAY);
  const rest = ms - days * DAY;
  // Civil-from-days (H. Hinnant), proleptic Gregorian, UTC.
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp < 10 ? mp + 3 : mp - 9;
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  const p2 = (x: number) => String(x).padStart(2, "0");
  const hh = Math.floor(rest / 3_600_000);
  const mm = Math.floor((rest % 3_600_000) / 60_000);
  const ss = Math.floor((rest % 60_000) / 1000);
  const ms3 = String(rest % 1000).padStart(3, "0");
  return `${y}-${p2(m)}-${p2(d)}T${p2(hh)}:${p2(mm)}:${p2(ss)}.${ms3}Z`;
}
/** "n days before the real clock", as an ISO instant, for rows the account_fit view reads. */
export const daysAgo = (n: number, from: number = nowMs()): string => isoAt(from - n * DAY);

let seq = 0;
export const idem = (label = "act"): string => `${label}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;

export async function wsId(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}
export async function ownerCtx(db: Db): Promise<ActionContext> {
  return { role: "owner", ws: await wsId(db), actorId: null };
}
export async function count(db: Db, sql: string, params: unknown[] = []): Promise<number> {
  return Number((await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).rows[0].n);
}

const TRACTION_FOR = { pre_seed: "no_customers", seed: "customers_1_30", series_a_plus: "repeatable" } as const;

/** Setup step 3 through BP-04b's real action: the stage, config v1 and its rubric. */
export async function withStage(db: Db, stage: CompanyStage): Promise<ActionContext> {
  const ctx = await ownerCtx(db);
  const r = await pickTraction(db, ctx, { traction: TRACTION_FOR[stage], idempotencyId: idem("stage") });
  if (!r.ok) throw new Error(`stage ${stage}: ${r.message}`);
  return ctx;
}

/**
 * Completes the stage's step 0 through BP-05a's own actions (SCREENS_SPEC §2 step 4):
 * pre-seed hypothesis; seed 3 best + 3 lost customers; Series A+ 3 closed-won deals; then the
 * founder confirms the shared facts (seed, Series A+) with no agent call (facts given directly).
 */
export async function completeStep0(db: Db, ctx: ActionContext, stage: CompanyStage): Promise<void> {
  const must = (r: { ok: boolean; message?: string }) => {
    if (!r.ok) throw new Error(`step 0: ${r.message ?? "refused"}`);
  };
  if (stage === "pre_seed") {
    must(
      await saveHypothesis(db, ctx, {
        customerType: "small accounting firms",
        problem: "month-end reconciliation takes days",
        evidence: "job posts asking for reconciliation analysts",
        keepKillRule: "Keep it if 2 of the first 80 accounts agree to a call; rethink it if none do.",
        idempotencyId: idem("hyp"),
      }),
    );
    return;
  }
  const kinds = stage === "seed" ? (["best", "best", "best", "lost", "lost", "lost"] as const) : (["won", "won", "won"] as const);
  let i = 0;
  for (const kind of kinds) must(await addStep0Customer(db, ctx, { kind, nameOrDomain: `customer${++i}.example`, idempotencyId: idem("s0") }));
  must(await confirmPattern(db, ctx, { facts: [{ text: "Uses a self-serve help center", confirmed: true }], idempotencyId: idem("pat") }));
}

/** The active rubric's criteria ids by position (BP-04b tables). */
export async function criteriaIds(db: Db, ws: string): Promise<Record<number, { id: string; freshnessDays: number; required: boolean }>> {
  const r = await db.query<{ id: string; position: number; freshness_days: number; required: boolean }>(
    `select c.id, c.position, c.freshness_days, c.required
       from icp_criteria c
       join agent_configs a on a.rubric_id = c.rubric_id
       join workspaces w on w.id = a.workspace_id and w.current_stage = a.stage
      where a.workspace_id = $1
        and a.version = (select max(version) from agent_configs x where x.workspace_id = a.workspace_id and x.stage = a.stage)
      order by c.position`,
    [ws],
  );
  return Object.fromEntries(r.rows.map((x) => [Number(x.position), { id: x.id, freshnessDays: Number(x.freshness_days), required: x.required }]));
}

/** Raw sources row (DATA_MODEL §3b, D159): state setup only; product code stores through BP-03b. */
export async function insertSource(db: Db, ws: string, cols: Record<string, unknown> = {}): Promise<string> {
  const url = (cols.url as string | undefined) ?? `https://acme.example/news/${++seq}`;
  const row: Record<string, unknown> = {
    workspace_id: ws,
    url,
    host: new URL(url).hostname.replace(/^www\./, ""),
    kind: "web_page",
    provenance: "search",
    outcome: "ok",
    media_type: "text/plain",
    snapshot_text: "Acme is hiring a second operations analyst to reconcile invoices by hand.",
    content_hash: `sha256-${seq}`,
    size_bytes: 80,
    lang: "en",
    truncated: false,
    fetched_at: daysAgo(0),
    published_at: daysAgo(10),
    ...cols,
  };
  const keys = Object.keys(row);
  const r = await db.raw.query<{ id: string }>(
    `insert into sources (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
    keys.map((k) => row[k]),
  );
  return r.rows[0].id;
}

/** Raw evidence claim whose quote was found in its stored snapshot (excerpt_found true). */
export async function insertClaim(db: Db, ws: string, sourceId: string, cols: Record<string, unknown> = {}): Promise<string> {
  const row: Record<string, unknown> = {
    workspace_id: ws,
    subject: "acme.example",
    field: "company_name",
    claim_text: "Acme reconciles invoices by hand.",
    quote: "hiring a second operations analyst to reconcile invoices by hand",
    stated_or_inferred: "stated",
    excerpt_found: true,
    source_id: sourceId,
    ...cols,
  };
  // BP-03b's schema: a found excerpt carries its offsets into the snapshot and when it was
  // checked (D361). Taken from the stored snapshot, so the row is what the quote checker writes.
  if (row.excerpt_found === true && row.quote_start === undefined) {
    const snap = await db.query<{ t: string | null }>("select snapshot_text as t from sources where id = $1", [sourceId]);
    const start = (snap.rows[0]?.t ?? "").indexOf(String(row.quote));
    row.quote_start = Math.max(0, start);
    row.quote_end = Math.max(0, start) + String(row.quote).length;
    row.checked_at = row.checked_at ?? daysAgo(0);
  }
  const keys = Object.keys(row);
  const r = await db.raw.query<{ id: string }>(
    `insert into evidence_claims (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
    keys.map((k) => row[k]),
  );
  return r.rows[0].id;
}

export type CheckSpec = "met" | "met_stale" | "not_met" | "unknown" | { state: "met" | "not_met"; ageDays: number };

export interface SeededCheck {
  position: number;
  criterionId: string;
  claimId: string | null;
  sourceId: string | null;
  url: string | null;
  quote: string | null;
}

/**
 * Writes one criterion check per position (1..n) for an account: "met" with a card dated
 * inside the criterion's window, "met_stale" with a card dated past it (so expires_at is in
 * the past), "not_met" with a card, "unknown" with none, or an explicit state and card age.
 * Raw inserts: state setup only. Each card's quote is in its source's stored snapshot.
 */
export async function setChecks(db: Db, ws: string, accountId: string, spec: CheckSpec[], domain = "acme.example"): Promise<SeededCheck[]> {
  const crit = await criteriaIds(db, ws);
  const out: SeededCheck[] = [];
  for (let i = 0; i < spec.length; i++) {
    const c = crit[i + 1];
    const raw = spec[i];
    const s = typeof raw === "string" ? raw : raw.state;
    let claimId: string | null = null;
    let sourceId: string | null = null;
    let url: string | null = null;
    let sourceDate: string | null = null;
    const quote = `criterion ${i + 1} evidence for ${domain} stated plainly here`;
    if (s !== "unknown") {
      const age = typeof raw === "object" ? raw.ageDays : s === "met_stale" ? c.freshnessDays + 5 : Math.min(5, Math.floor(c.freshnessDays / 2));
      sourceDate = daysAgo(age);
      url = `https://${domain}/evidence/${i + 1}`;
      sourceId = await insertSource(db, ws, { url, published_at: sourceDate, snapshot_text: `On this page: ${quote}. More text follows.` });
      claimId = await insertClaim(db, ws, sourceId, { subject: domain, quote });
    }
    await db.raw.query(
      `insert into criterion_checks (workspace_id, account_id, criterion_id, state, claim_id, source_date, checked_at)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [ws, accountId, c.id, s === "met_stale" ? "met" : s, claimId, sourceDate, daysAgo(0)],
    );
    out.push({ position: i + 1, criterionId: c.id, claimId, sourceId, url, quote: s === "unknown" ? null : quote });
  }
  return out;
}

// ---------------------------------------------------------------------------------------
// Fakes of the CT-1 research client and QX, writing real `sources` rows.
// ---------------------------------------------------------------------------------------
export interface WebPage {
  url: string;
  text: string;
  outcome?: PageOutcome;
  publishedAt?: string | null;
  /** QX facts this page yields (quotes must be in `text`). */
  facts?: QxFact[];
}
export interface FakeWeb {
  client: ResearchClient;
  sources: SourceReader;
  qx: Quarantine;
  /** Every call in order, e.g. "search:acme hiring", "fetch:https://…", "qx:https://…". */
  calls: string[];
  /** Number of searches and fetches the client answered (refusals excluded). */
  used: { searches: number; fetches: number };
}

/**
 * A web the researcher can use. Any query returns `hitsFor(query)` (default: every page);
 * `capAfter` makes the client refuse with cost_cap after that many answered calls (budget
 * exhaustion mid-account).
 */
export function fakeWeb(
  db: Db,
  ws: string,
  pages: WebPage[],
  opts: { hitsFor?: (query: string) => SearchHit[]; capAfter?: number; onSearch?: (query: string) => Promise<void> } = {},
): FakeWeb {
  const calls: string[] = [];
  const used = { searches: 0, fetches: 0 };
  const seen = new Set<string>();
  const views = new Map<string, SourceView>();
  const capped = () => opts.capAfter !== undefined && used.searches + used.fetches >= opts.capAfter;
  const client: ResearchClient = {
    async search(query: string): Promise<SearchResult> {
      calls.push(`search:${query}`);
      await opts.onSearch?.(query);
      if (capped()) return { status: "refused", reason: "cost_cap" };
      used.searches++;
      const hits = opts.hitsFor ? opts.hitsFor(query) : pages.map((p) => ({ url: p.url, title: "Result", pageAge: p.publishedAt ?? null }));
      for (const h of hits) seen.add(h.url);
      return { status: "ok", results: hits, dropped: 0 };
    },
    allowUserUrl(url: string) {
      seen.add(url);
    },
    async fetch(url: string): Promise<FetchResult> {
      calls.push(`fetch:${url}`);
      if (/linkedin\.com|lnkd\.in/i.test(url)) return { status: "refused", reason: "linkedin" };
      if (capped()) return { status: "refused", reason: "cost_cap" };
      // A URL already stored as a source (the verifier's re-fetch) or found by search may be fetched.
      if (!seen.has(url) && !pages.some((x) => x.url === url)) return { status: "refused", reason: "not_in_provenance" };
      used.fetches++;
      const p = pages.find((x) => x.url === url);
      const outcome: PageOutcome = p ? (p.outcome ?? "ok") : "not_found"; // a listed page reads "ok" unless it says otherwise (D360)
      const id = await insertSource(db, ws, {
        url,
        outcome,
        outcome_reason: outcome === "ok" ? null : `couldn't read: ${outcome}`,
        snapshot_text: outcome === "ok" ? (p?.text ?? null) : null,
        content_hash: outcome === "ok" ? `sha256-${url}` : null,
        published_at: p?.publishedAt ?? null,
      });
      views.set(id, {
        id,
        url,
        host: new URL(url).hostname,
        provenance: "search",
        outcome,
        outcomeReason: outcome === "ok" ? null : `couldn't read: ${outcome}`,
        mediaType: "text/plain",
        snapshotText: outcome === "ok" ? (p?.text ?? null) : null,
        fetchedAt: isoAt(NOW),
      });
      return { status: "stored", sourceId: id, outcome };
    },
  };
  const qx: Quarantine = {
    async extract(input: QxInput): Promise<QxResult> {
      calls.push(`qx:${input.url ?? "reply"}`);
      const p = pages.find((x) => x.url === input.url);
      return {
        ok: true,
        output: {
          url: input.url,
          published_at: p?.publishedAt ?? null,
          company_domain: input.url ? new URL(input.url).hostname.replace(/^www\./, "") : null,
          source_type: input.kind,
          facts: p?.facts ?? [],
          injection_suspected: false,
          followable_urls: [],
        },
      };
    },
  };
  return { client, sources: { get: async (id) => views.get(id) ?? null }, qx, calls, used };
}

/** The researcher's model seams, as raw model JSON (code validates it: AI-08, AI-09, AI-10). */
export interface ModelScript {
  /** Raw planner output for a topic: { queries: string[] }. */
  plan?: (input: { stage: CompanyStage; topic: string; domain: string; counter: boolean }) => unknown;
  /** Raw judge output: { results: [{ criterion, state, card_ids }], met_count? }. */
  judge?: (input: { stage: CompanyStage; criteria: { position: number; label: string }[]; cards: { cardId: string; field: string; quote: string; url: string; publishedAt: string | null }[] }) => unknown;
  /** Raw verifier judge output per card: { answer: "yes" | "no" | "cant_tell" }. */
  verify?: (input: { criterion: string; claim: string; quote: string }) => unknown;
}

export function modelSeams(script: ModelScript = {}) {
  const prompts: string[] = [];
  return {
    prompts,
    planQueries: async (input: { stage: CompanyStage; topic: string; domain: string; counter: boolean }) => {
      prompts.push(`plan:${input.topic}${input.counter ? ":counter" : ""}`);
      return script.plan ? script.plan(input) : { queries: [`${input.domain} ${input.topic}${input.counter ? " problems" : ""}`] };
    },
    judgeCriteria: async (input: Parameters<NonNullable<ModelScript["judge"]>>[0]) => {
      prompts.push("judge");
      return script.judge
        ? script.judge(input)
        : { results: input.criteria.map((c) => ({ criterion: c.position, state: "unknown", card_ids: [] as string[] })) };
    },
    verifyCard: async (input: { criterion: string; claim: string; quote: string }) => {
      prompts.push("verify");
      return script.verify ? script.verify(input) : { answer: "yes" };
    },
  };
}

/** Hand-computed account fixtures for the rubric engine (AT3, AT4). */
export const ALL_MET: CheckSpec[] = Array(10).fill("met");
export const NINE_AND_STALE: CheckSpec[] = [...Array(9).fill("met"), "met_stale"];
