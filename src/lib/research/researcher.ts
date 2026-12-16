/**
 * Agent 3, the account researcher (AGENTS §3 agent 3, §4 stage configs, F-S2-16).
 * For one account: refuse at once if its domain is suppressed (GC-D3: before any search, fetch
 * or model call); plan queries per topic in the stage's order (the plan comes before any
 * fetch); search and fetch inside the stage's search and fetch budgets; read every readable page
 * only through the quarantined extractor (QX, BP-03c); store each fact as an evidence card whose
 * quote the checker finds in the stored snapshot (BP-03b); run at least 2 counter-evidence
 * searches; then the judge's raw answer is validated and stored by the rubric engine, which
 * counts N itself (AI-46) and keeps a met criterion only with a valid card.
 * Stop reasons: the cost limit or budget (partial cards stay, the criteria and tier are left as
 * they were, the account is re-queued once), a stage switch (nothing is judged on the old
 * rubric). Nothing here moves an account toward review.
 */
import type { Db } from "../db/open";
import type { CompanyStage } from "../contracts/stage-config";
import type { ResearchClient, SourceReader } from "../contracts/research";
import type { Quarantine } from "../contracts/qx";
import { recordDiagnostic } from "../db/diagnostics";
import { jobKey, CURRENT_JOB_SCHEMA_VERSION } from "../jobs/queue";
import { readActiveConfig, readCurrentStage } from "../stage/config";
import { isSuppressedTarget } from "../suppression/check";
import { storeClaim } from "./store";
import { activeCriteria, applyModelCriteria } from "./rubric";
import { PlanOutputSchema } from "./schemas";
import { retierAccount } from "./tiers";
import { hostOf } from "./denylist";
import { classifyDomainPage, confirmedRedirect, DOMAIN_MESSAGES, REDIRECT_NOT_SAME, REDIRECT_SAME, redirectUnlockPrefix } from "./domain-check";
import { openQuestion } from "../jobs/questions";

/** AGENTS §4 "Order": the research topics per stage, in order. */
export const RESEARCH_ORDER: Record<CompanyStage, readonly string[]> = {
  pre_seed: ["pain_mentions", "workaround", "funding_vertical", "reachability"],
  seed: ["lookalike", "dated_pain", "trigger", "relationship_path"],
  series_a_plus: ["champion_moves", "trigger", "hiring", "priority", "buying_group"],
};

/** AGENTS §3 agent 3: at least this many counter-evidence searches per account. */
export const COUNTER_SEARCHES = 2;

export const RESEARCH_STOP = {
  suppressed: "Not researched: this company is on your do-not-contact list (opted out).",
  budget: "Stopped: the research budget or daily cost limit ran out. What was found is kept, and it will try once more later.",
  stage: "Stopped: your stage changed, so this account will be re-checked on the new rubric.",
  missing: "That company isn't in your list.",
  noStage: "Pick your stage first.",
} as const;

export interface CardForJudge {
  cardId: string;
  field: string;
  quote: string;
  url: string;
  publishedAt: string | null;
}

export interface ResearcherDeps {
  research: ResearchClient;
  sources: SourceReader;
  qx: Quarantine;
  /** Raw model JSON: { queries: string[] } (validated here). */
  planQueries(input: { stage: CompanyStage; topic: string; domain: string; counter: boolean }): Promise<unknown>;
  /** Raw model JSON: { results: [{ criterion, state, card_ids }] } (validated by the rubric engine). */
  judgeCriteria(input: { stage: CompanyStage; criteria: { position: number; label: string }[]; cards: CardForJudge[] }): Promise<unknown>;
}

export type TraceKind = "search" | "counter_search" | "fetch";

export interface ResearchOutcome {
  status: "done" | "stopped" | "refused";
  stopReason: string | null;
  trace: { topic: string; kind: TraceKind }[];
}

class Stop extends Error {
  constructor(
    readonly reason: string,
    readonly redirectTo: string | null = null,
  ) {
    super(reason);
  }
}

/** How long the Owner has to confirm a redirect before the safe default (not the same company) applies. */
const REDIRECT_QUESTION_MS = 7 * 86_400_000;

export async function runResearcher(db: Db, deps: ResearcherDeps, input: { ws: string; accountId: string; nowMs: number }): Promise<ResearchOutcome> {
  const trace: ResearchOutcome["trace"] = [];
  const acct = await db.query<{ domain_norm: string }>("select domain_norm from accounts where id::text = $1 and workspace_id = $2", [input.accountId, input.ws]);
  const domain = acct.rows[0]?.domain_norm;
  if (!domain) return { status: "refused", stopReason: RESEARCH_STOP.missing, trace };
  // GC-D3: suppression first, before any search, fetch or model call.
  if (await isSuppressedTarget(db, { domain })) {
    await markStopped(db, input.ws, input.accountId, RESEARCH_STOP.suppressed);
    return { status: "refused", stopReason: RESEARCH_STOP.suppressed, trace };
  }
  // WEB-33: after the Owner confirms a redirect, evidence is about the final domain.
  const confirmedTo = await confirmedRedirect(db, input.ws, input.accountId);
  if (confirmedTo && (await isSuppressedTarget(db, { domain: confirmedTo }))) {
    await markStopped(db, input.ws, input.accountId, RESEARCH_STOP.suppressed);
    return { status: "refused", stopReason: RESEARCH_STOP.suppressed, trace };
  }
  const subject = confirmedTo ?? domain;
  const stage = await readCurrentStage(db, input.ws);
  const config = await readActiveConfig(db, input.ws);
  if (!stage || !config) return { status: "refused", stopReason: RESEARCH_STOP.noStage, trace };

  const budget = { search: config.searchBudget, fetch: config.fetchBudget };
  const used = { search: 0, fetch: 0 };
  const fetched = new Set<string>();
  const cards: CardForJudge[] = [];

  const assertStage = async () => {
    if ((await readCurrentStage(db, input.ws)) !== stage) throw new Stop(RESEARCH_STOP.stage);
  };

  const queriesFor = async (topic: string, counter: boolean): Promise<string[]> => {
    const raw = await deps.planQueries({ stage, topic, domain, counter });
    const parsed = PlanOutputSchema.safeParse(raw);
    if (!parsed.success) {
      await recordDiagnostic(db.raw, { code: "research.plan_output_refused", context: { accountId: input.accountId, topic } });
      return [];
    }
    return parsed.data.queries;
  };

  const readPage = async (url: string) => {
    if (fetched.has(url) || used.fetch >= budget.fetch) return;
    fetched.add(url);
    const f = await deps.research.fetch(url);
    if (f.status === "refused") {
      if (f.reason === "cost_cap" || f.reason === "spend_paused") throw new Stop(RESEARCH_STOP.budget);
      return; // LinkedIn, provenance or host limits: that page is skipped, never evidence
    }
    used.fetch++;
    trace.push({ topic: currentTopic, kind: "fetch" });
    if (f.outcome !== "ok") return; // a missing or unreadable page is never evidence
    const view = await deps.sources.get(f.sourceId);
    if (!view || view.snapshotText === null) return;
    // WEB-33 / WEB-34: the company's own pages are checked before anything on them is evidence.
    const host = hostOf(view.url);
    if (host === domain || host === subject) {
      const verdict = classifyDomainPage({ accountDomain: host, url, finalUrl: view.url !== url ? view.url : null, text: view.snapshotText });
      if (verdict.kind === "parked") throw new Stop(DOMAIN_MESSAGES.parked);
      if (verdict.kind === "redirected" && verdict.to !== subject && !(confirmedTo && host === domain)) {
        throw new Stop(DOMAIN_MESSAGES.redirected(verdict.to), verdict.to);
      }
    }
    const qx = await deps.qx.extract({ kind: "web_page", text: view.snapshotText, mediaType: "text/plain", url: view.url });
    if (!qx.ok || qx.output.injection_suspected) return;
    const published = qx.output.published_at;
    for (const fact of qx.output.facts) {
      const stored = await storeClaim(db, {
        ws: input.ws,
        url: view.url,
        subject,
        claimText: `${fact.field}: ${fact.value}`.slice(0, 500),
        quote: fact.quote,
        statedOrInferred: "stated",
      });
      if (stored.ok && stored.verified) cards.push({ cardId: stored.claimId, field: fact.field, quote: fact.quote, url: view.url, publishedAt: published });
    }
  };

  // The company's own pages are read first, so a parked or redirected domain stops research
  // before any other page becomes evidence about it (WEB-33, WEB-34).
  const ownFirst = <T extends { url: string }>(hits: readonly T[]): T[] => {
    const own = (u: string) => hostOf(u) === domain || hostOf(u) === subject;
    return [...hits.filter((h) => own(h.url)), ...hits.filter((h) => !own(h.url))];
  };

  const search = async (query: string, topic: string, kind: "search" | "counter_search") => {
    if (used.search >= budget.search) return;
    const r = await deps.research.search(query);
    if (r.status === "refused") {
      if (r.reason === "cost_cap" || r.reason === "spend_paused") throw new Stop(RESEARCH_STOP.budget);
      return;
    }
    used.search++;
    trace.push({ topic, kind });
    if (r.status !== "ok") return;
    for (const hit of ownFirst(r.results)) await readPage(hit.url);
  };

  let currentTopic = "";
  try {
    const topics = RESEARCH_ORDER[stage];
    for (const topic of topics) {
      currentTopic = topic;
      await assertStage();
      // Keep room for the counter-evidence searches inside the search budget.
      const room = budget.search - COUNTER_SEARCHES - used.search;
      if (room <= 0) break;
      for (const q of (await queriesFor(topic, false)).slice(0, room)) await search(q, topic, "search");
    }
    for (let i = 0; i < COUNTER_SEARCHES; i++) {
      const topic = topics[i % topics.length];
      currentTopic = topic;
      await assertStage();
      const q = (await queriesFor(topic, true))[0];
      if (q) await search(q, topic, "counter_search");
    }
    await assertStage();
    const criteria = await activeCriteria(db, input.ws);
    const raw = await deps.judgeCriteria({ stage, criteria: criteria.map((c) => ({ position: c.position, label: c.label })), cards });
    await assertStage();
    const applied = await applyModelCriteria(db, { ws: input.ws, accountId: input.accountId, raw });
    if (!applied.ok) {
      await markStopped(db, input.ws, input.accountId, applied.reason);
      return { status: "stopped", stopReason: applied.reason, trace };
    }
    await retierAccount(db, input.ws, input.accountId);
    await db.writeInfra(`research.done:${input.accountId}:${crypto.randomUUID()}`, async (tx) => {
      await tx.query("update accounts set researched_at = to_timestamp($3 / 1000.0), research_stop_reason = null where id::text = $2 and workspace_id = $1", [
        input.ws,
        input.accountId,
        input.nowMs,
      ]);
      // BP-25 (D583): the counter-evidence searches are logged, so "None found" can rest on them.
      await tx.query("update accounts set counter_searches = greatest(counter_searches, $3) where id::text = $2 and workspace_id = $1", [
        input.ws,
        input.accountId,
        trace.filter((t) => t.kind === "counter_search").length,
      ]);
    });
    return { status: "done", stopReason: null, trace };
  } catch (e) {
    if (!(e instanceof Stop)) throw e;
    await markStopped(db, input.ws, input.accountId, e.reason);
    if (e.redirectTo) await askRedirect(db, input.ws, input.accountId, domain, e.redirectTo, input.nowMs);
    if (e.reason === RESEARCH_STOP.budget) await requeueOnce(db, input.ws, input.accountId);
    return { status: "stopped", stopReason: e.reason, trace };
  }
}

async function markStopped(db: Db, ws: string, accountId: string, reason: string): Promise<void> {
  await db.writeInfra(`research.stop:${accountId}:${crypto.randomUUID()}`, async (tx) => {
    await tx.query("update accounts set research_stop_reason = $3 where id::text = $2 and workspace_id = $1", [ws, accountId, reason]);
  });
}

/** WEB-33: one open "same company?" question per account and target, for the Owner to confirm. */
async function askRedirect(db: Db, ws: string, accountId: string, domain: string, to: string, nowMs: number): Promise<void> {
  const unlocks = `${redirectUnlockPrefix(accountId)}${to}`;
  const open = await db.query("select 1 from agent_questions where workspace_id = $1 and status = 'open' and unlocks = $2", [ws, unlocks]);
  if (open.rows.length > 0) return;
  await openQuestion(db, {
    ws,
    question: `${domain} now goes to ${to}. Is ${to} the same company?`,
    options: [
      { id: REDIRECT_SAME, label: "Yes, research it as " + to },
      { id: REDIRECT_NOT_SAME, label: "No" },
    ],
    safeDefault: REDIRECT_NOT_SAME,
    expiresAtMs: nowMs + REDIRECT_QUESTION_MS,
    unlocks,
  });
}

/** A budget stop re-queues the account once (AGENTS §3 agent 3 "Fail"); a second stop does not. */
async function requeueOnce(db: Db, ws: string, accountId: string): Promise<void> {
  const payload = { accountId, retry: 1 };
  await db.writeInfra(`research.requeue:${ws}:${accountId}`, async (tx) => {
    await tx.query(
      `insert into jobs (workspace_id, kind, payload, schema_version, idempotency_key, run_after, status, attempts, max_attempts)
       values ($1, 'research', $2::jsonb, $3, $4, now() + interval '1 hour', 'queued', 0, 1)
       on conflict (workspace_id, idempotency_key) do nothing`,
      [ws, JSON.stringify(payload), CURRENT_JOB_SCHEMA_VERSION, jobKey("research", ws, payload)],
    );
  });
}
