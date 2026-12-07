// BP-05a tests-first (tests-ahead draft): agent 3 (account researcher) with the three stage
// configs, budgets, counter-evidence and stop reasons; the suppression check before research
// (GC-D3); agent 4 (criteria verifier) and re-tiering; a stage switch mid-batch (AGENTS §6, D170).
//
// Module API these tests fix:
//   @/lib/research/researcher  runResearcher(db, deps, { ws, accountId, nowMs }) ->
//       { status: "done" | "stopped" | "refused"; stopReason: string | null; trace: { topic, kind: "search"|"counter_search"|"fetch" }[] }
//     deps = { research: ResearchClient, sources: SourceReader, qx: Quarantine,
//              planQueries(input) -> raw model JSON, judgeCriteria(input) -> raw model JSON }
//     Topics per stage, in AGENTS §4 order: RESEARCH_ORDER (exported).
//   @/lib/research/verifier    runVerifier(db, deps, { ws, accountId, nowMs }) ->
//       { results: { position, outcome: "verified"|"mismatch"|"stale"|"link_dead" }[]; tier }
//     deps = { research, sources, verifyCard(input) -> raw model JSON }
//   @/lib/research/batch       runBatch(db, deps, { ws, accountIds, nowMs }) -> { done: string[]; stopped: { accountId, reason } | null }
//   @/lib/research/stage-switch applyStageSwitch(db, deps, { ws, nowMs })
//   @/lib/suppression/hash     emailHash(db, email), domainHash(db, domain)
import { describe, it, expect, afterEach } from "vitest";
import { openMemoryDb, type Db } from "../support/db";
import {
  ALL_MET,
  DAY,
  NOW,
  completeStep0,
  count,
  criteriaIds,
  daysAgo,
  fakeWeb,
  idem,
  modelSeams,
  setChecks,
  withStage,
  type WebPage,
} from "../support/research-engine";
import type { CompanyStage } from "@/lib/contracts/stage-config";
import { upsertAccount } from "@/lib/research/accounts";
import { runResearcher, RESEARCH_ORDER } from "@/lib/research/researcher";
import { runVerifier } from "@/lib/research/verifier";
import { runBatch } from "@/lib/research/batch";
import { applyStageSwitch } from "@/lib/research/stage-switch";
import { retierAccount } from "@/lib/research/tiers";
import { domainHash } from "@/lib/suppression/hash";
import { switchStage } from "@/lib/stage/actions";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

/** AGENTS §4 "Order" row, as the topic ids the tests fix. */
const ORDER: Record<CompanyStage, string[]> = {
  pre_seed: ["pain_mentions", "workaround", "funding_vertical", "reachability"],
  seed: ["lookalike", "dated_pain", "trigger", "relationship_path"],
  series_a_plus: ["champion_moves", "trigger", "hiring", "priority", "buying_group"],
};
/** AGENTS §4 "Search / fetch budget (L)". */
const BUDGET: Record<CompanyStage, { search: number; fetch: number }> = {
  pre_seed: { search: 8, fetch: 20 },
  seed: { search: 6, fetch: 15 },
  series_a_plus: { search: 8, fetch: 25 },
};

const pagesFor = (domain: string): WebPage[] => [
  {
    url: `https://${domain}/careers/ops-analyst`,
    text: `${domain} is hiring an operations analyst to reconcile invoices by hand every month.`,
    publishedAt: daysAgo(8, NOW),
    facts: [{ field: "job_title", value: "Operations analyst", quote: "hiring an operations analyst to reconcile invoices by hand" }],
  },
  {
    url: `https://${domain}/blog/funding`,
    text: `${domain} raised a seed round to expand its finance team this quarter.`,
    publishedAt: daysAgo(20, NOW),
    facts: [{ field: "change_title", value: "Seed round", quote: "raised a seed round to expand its finance team" }],
  },
];

async function setup(stage: CompanyStage, domain = "acme.example") {
  const d = await openMemoryDb();
  const ctx = await withStage(d, stage);
  await completeStep0(d, ctx, stage);
  const r = await upsertAccount(d, ctx, { domain, name: "Acme", idempotencyId: idem("a") });
  if (!r.ok || !r.data) throw new Error("account");
  return { db: d, ctx, accountId: r.data.accountId };
}

describe("BP-05a agent 3 follows each stage's order and budget (acceptance 2)", () => {
  for (const stage of ["pre_seed", "seed", "series_a_plus"] as const) {
    it(`${stage}: plan in AGENTS §4 order, budget kept, ≥2 counter-searches, all 10 criteria resolved`, async () => {
      // @spec: prompts/BP-05a-research-engine.md "Given each stage's step 0 completed on fixtures When the batch runs Then the researcher"
      const s = await setup(stage);
      db = s.db;
      expect(RESEARCH_ORDER[stage]).toEqual(ORDER[stage]);
      const web = fakeWeb(db, s.ctx.ws, pagesFor("acme.example"));
      const model = modelSeams({
        judge: (input) => ({
          results: input.criteria.map((c) => {
            const card = input.cards[0];
            if (c.position === 1 && card) return { criterion: c.position, state: "met", card_ids: [card.cardId] };
            if (c.position === 2 && input.cards[1]) return { criterion: c.position, state: "not_met", card_ids: [input.cards[1].cardId] };
            return { criterion: c.position, state: "unknown", card_ids: [] };
          }),
        }),
      });
      const out = await runResearcher(db, { research: web.client, sources: web.sources, qx: web.qx, ...model }, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
      expect(out.status).toBe("done");

      // Plan follows the stage order (first appearance of each topic).
      const topics = [...new Set(out.trace.filter((t) => t.kind === "search").map((t) => t.topic))];
      expect(topics).toEqual(ORDER[stage]);
      // The plan is written before any fetch (AGENTS §3 agent 3, prompt step 1).
      expect(model.prompts.indexOf(`plan:${ORDER[stage][0]}`)).toBeGreaterThanOrEqual(0);
      expect(web.calls.findIndex((c) => c.startsWith("fetch:"))).toBeGreaterThan(web.calls.findIndex((c) => c.startsWith("search:")));
      // Budget kept.
      expect(web.used.searches).toBeLessThanOrEqual(BUDGET[stage].search);
      expect(web.used.fetches).toBeLessThanOrEqual(BUDGET[stage].fetch);
      // At least 2 counter-evidence searches logged.
      expect(out.trace.filter((t) => t.kind === "counter_search").length).toBeGreaterThanOrEqual(2);
      // All 10 criteria resolved as met / not met / unknown.
      const states = await db.query<{ state: string }>("select state from criterion_checks where account_id = $1", [s.accountId]);
      expect(states.rows).toHaveLength(10);
      for (const r of states.rows) expect(["met", "not_met", "unknown"]).toContain(r.state);
      // Every met criterion has a card inside its window whose quote was found in the snapshot.
      const met = await db.query<{ found: boolean; inside: boolean }>(
        `select e.excerpt_found as found, (k.expires_at > to_timestamp($2 / 1000.0)) as inside
           from criterion_checks k join evidence_claims e on e.id = k.claim_id
          where k.account_id = $1 and k.state = 'met'`,
        [s.accountId, NOW],
      );
      expect(met.rows.length).toBeGreaterThan(0);
      for (const r of met.rows) expect(r).toEqual({ found: true, inside: true });
      // Untrusted pages reached the planner only through QX.
      expect(web.calls.filter((c) => c.startsWith("qx:")).length).toBe(web.used.fetches);
    });
  }

  it("a missing page is never evidence: a not_found fetch adds no card", async () => {
    // @spec: docs/spec/AGENTS.md "A missing page is never evidence"
    const s = await setup("seed");
    db = s.db;
    const web = fakeWeb(db, s.ctx.ws, [{ url: "https://acme.example/gone", text: "", outcome: "not_found" }]);
    const model = modelSeams({ judge: (input) => ({ results: input.criteria.map((c) => ({ criterion: c.position, state: input.cards.length ? "met" : "unknown", card_ids: input.cards.map((x) => x.cardId) })) }) });
    await runResearcher(db, { research: web.client, sources: web.sources, qx: web.qx, ...model }, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    expect(await count(db, "select 1 from criterion_checks where account_id = $1 and state = 'met'", [s.accountId])).toBe(0);
  });
});

describe("BP-05a budget runs out mid-account (acceptance 12)", () => {
  it("partial results are saved with a stop reason, the account keeps its tier, nothing reaches review, it is re-queued once", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Given the budget runs out mid-account When the researcher stops Then partial results are"
    const s = await setup("seed");
    db = s.db;
    await setChecks(db, s.ctx.ws, s.accountId, ["met", "met", "met", "met", "met", "unknown", "unknown", "unknown", "unknown", "unknown"]);
    const tier0 = await retierAccount(db, s.ctx.ws, s.accountId);
    const status0 = (await db.query<{ s: string }>("select status as s from accounts where id = $1", [s.accountId])).rows[0].s;
    const web = fakeWeb(db, s.ctx.ws, pagesFor("acme.example"), { capAfter: 2 });
    const model = modelSeams();
    const out = await runResearcher(db, { research: web.client, sources: web.sources, qx: web.qx, ...model }, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    expect(out.status).toBe("stopped");
    expect(out.stopReason).toMatch(/budget|cost/i);
    const after = await db.query<{ tier: string; s: string }>("select tier, status as s from accounts where id = $1", [s.accountId]);
    expect(after.rows[0]).toEqual({ tier: tier0, s: status0 });
    expect(["awaiting_owner", "approved"]).not.toContain(after.rows[0].s);
    expect(await count(db, "select 1 from jobs where kind = 'research' and payload->>'accountId' = $1", [s.accountId])).toBe(1);
    // Second stop: not re-queued again (re-queue once).
    await runResearcher(db, { research: web.client, sources: web.sources, qx: web.qx, ...model }, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    expect(await count(db, "select 1 from jobs where kind = 'research' and payload->>'accountId' = $1", [s.accountId])).toBe(1);
  });
});

describe("BP-05a suppression is checked before research (acceptance 14, GC-D3)", () => {
  it("a suppressed domain is refused before any search, fetch or model call", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Given a suppressed email or domain When research is requested for that person Then it is"
    const s = await setup("seed", "optedout.example");
    db = s.db;
    const h = await domainHash(db, "optedout.example");
    await db.raw.query("insert into suppression_global (email_hash, domain_hash, reason, first_seen_at) values (null, $1, 'dnc_manual', now())", [h]);
    const web = fakeWeb(db, s.ctx.ws, pagesFor("optedout.example"));
    const model = modelSeams();
    const runs0 = await count(db, "select 1 from agent_runs");
    const out = await runResearcher(db, { research: web.client, sources: web.sources, qx: web.qx, ...model }, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    expect(out.status).toBe("refused");
    expect(out.stopReason).toMatch(/suppress|opted out|do not contact/i);
    expect(web.calls).toEqual([]);
    expect(model.prompts).toEqual([]);
    expect(await count(db, "select 1 from agent_runs")).toBe(runs0); // no model run was started
  });
});

describe("BP-05a agent 4 verifier (acceptance 10, WEB-32, D170)", () => {
  it("a card whose quote no longer appears on the page becomes unknown and the account is re-tiered; the re-fetch is a new snapshot", async () => {
    // @spec: prompts/BP-05a-research-engine.md "The re-fetch is saved as a new stored snapshot (new source row)"
    const s = await setup("seed");
    db = s.db;
    const seeded = await setChecks(db, s.ctx.ws, s.accountId, ["met", "met", "met", "met", "met", "met", { state: "met", ageDays: 5 }, "unknown", "unknown", "unknown"]);
    expect(await retierAccount(db, s.ctx.ws, s.accountId)).toBe("A");
    const sources0 = await count(db, "select 1 from sources");
    const original = await db.query<{ t: string }>("select snapshot_text as t from sources where id = $1", [seeded[6].sourceId]);

    // Today the trigger page (criterion 7) no longer carries the quote; the others still do.
    const pages: WebPage[] = seeded
      .filter((x) => x.url)
      .map((x) => ({ url: x.url!, text: x.position === 7 ? "This page was rewritten and says something else now." : `On this page: ${x.quote}. More text follows.` }));
    const web = fakeWeb(db, s.ctx.ws, pages);
    const out = await runVerifier(db, { research: web.client, sources: web.sources, ...modelSeams() }, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    expect(out.results.find((r) => r.position === 7)?.outcome).toBe("mismatch");
    const c7 = await db.query<{ state: string }>(
      "select k.state from criterion_checks k join icp_criteria c on c.id = k.criterion_id where k.account_id = $1 and c.position = 7",
      [s.accountId],
    );
    expect(c7.rows[0].state).toBe("unknown");
    expect(out.tier).not.toBe("A");
    expect((await db.query<{ tier: string }>("select tier from accounts where id = $1", [s.accountId])).rows[0].tier).toBe(out.tier);
    // New snapshots stored; the original card keeps its own snapshot.
    expect(await count(db, "select 1 from sources")).toBeGreaterThan(sources0);
    expect((await db.query<{ t: string }>("select snapshot_text as t from sources where id = $1", [seeded[6].sourceId])).rows).toEqual(original.rows);
  });

  it("the judge saying 'no' or 'can't tell' makes the criterion unknown; a dead link too", async () => {
    // @spec: docs/spec/AGENTS.md "the URL resolves, the quote is found, the date is inside the window and the judge says yes"
    const s = await setup("seed");
    db = s.db;
    const seeded = await setChecks(db, s.ctx.ws, s.accountId, ["met", "met", "met", "unknown", "unknown", "unknown", "unknown", "unknown", "unknown", "unknown"]);
    const pages: WebPage[] = seeded
      .filter((x) => x.url && x.position !== 3)
      .map((x) => ({ url: x.url!, text: `On this page: ${x.quote}. More text follows.` }));
    pages.push({ url: seeded[2].url!, text: "", outcome: "not_found" });
    const web = fakeWeb(db, s.ctx.ws, pages);
    const model = modelSeams({ verify: (input) => ({ answer: input.quote.includes("criterion 2 ") ? "cant_tell" : "yes" }) });
    const out = await runVerifier(db, { research: web.client, sources: web.sources, ...model }, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW });
    const byPos = Object.fromEntries(out.results.map((r) => [r.position, r.outcome]));
    expect(byPos[1]).toBe("verified");
    expect(byPos[2]).toBe("mismatch");
    expect(byPos[3]).toBe("link_dead");
    const states = await db.query<{ p: number; state: string }>(
      "select c.position as p, k.state from criterion_checks k join icp_criteria c on c.id = k.criterion_id where k.account_id = $1 and c.position <= 3 order by c.position",
      [s.accountId],
    );
    expect(states.rows.map((r) => r.state)).toEqual(["met", "unknown", "unknown"]);
  });

  it("a stale card (past its window) is reported stale and never counted", async () => {
    // @spec: docs/spec/AGENTS.md "verified, mismatch, stale or link_dead"
    const s = await setup("seed");
    db = s.db;
    const seeded = await setChecks(db, s.ctx.ws, s.accountId, ["met_stale"]);
    const web = fakeWeb(db, s.ctx.ws, [{ url: seeded[0].url!, text: `On this page: ${seeded[0].quote}. More text follows.` }]);
    const out = await runVerifier(db, { research: web.client, sources: web.sources, ...modelSeams() }, { ws: s.ctx.ws, accountId: s.accountId, nowMs: NOW + 400 * DAY });
    expect(out.results[0].outcome).toBe("stale");
  });
});

describe("BP-05a stage switch re-checks un-approved accounts (acceptance 15, AGENTS §6, D170)", () => {
  it("seed -> Series A+: new rubric with new criteria unknown (never not met), re-checked by agent 4 and re-tiered", async () => {
    // @spec: prompts/BP-05a-research-engine.md "Given a seed workspace with researched un-approved accounts When the founder switches to"
    const s = await setup("seed");
    db = s.db;
    const b = await upsertAccount(db, s.ctx, { domain: "beta.example", name: "Beta", idempotencyId: idem("a") });
    const ids = [s.accountId, b.ok && b.data ? b.data.accountId : ""];
    await setChecks(db, s.ctx.ws, ids[0], ALL_MET);
    await setChecks(db, s.ctx.ws, ids[1], ALL_MET, "beta.example");
    for (const id of ids) await retierAccount(db, s.ctx.ws, id);

    expect((await switchStage(db, s.ctx, { to: "series_a_plus", idempotencyId: idem("sw") })).ok).toBe(true);
    const web = fakeWeb(db, s.ctx.ws, []);
    await applyStageSwitch(db, { research: web.client, sources: web.sources, qx: web.qx, ...modelSeams() }, { ws: s.ctx.ws, nowMs: NOW });

    const crit = await criteriaIds(db, s.ctx.ws); // the Series A+ rubric now
    for (const id of ids) {
      const rows = await db.query<{ criterion_id: string; state: string }>("select criterion_id, state from criterion_checks where account_id = $1", [id]);
      const onNew = rows.rows.filter((r) => Object.values(crit).some((c) => c.id === r.criterion_id));
      expect(onNew).toHaveLength(10);
      for (const r of onNew) expect(r.state).not.toBe("not_met");
      expect(onNew.every((r) => r.state === "unknown")).toBe(true); // every Series A+ criterion is new
      expect((await db.query<{ tier: string }>("select tier from accounts where id = $1", [id])).rows[0].tier).toBe("D");
    }
    expect(await count(db, "select 1 from jobs where kind = 'verify'")).toBeGreaterThanOrEqual(2);
  });

  it("a batch running at the switch stops at the next account and keeps its partial results with a stop reason", async () => {
    // @spec: prompts/BP-05a-research-engine.md "a batch running at the switch stops at the next account"
    const s = await setup("seed");
    db = s.db;
    const more: string[] = [];
    for (const d of ["beta.example", "gamma.example"]) {
      const r = await upsertAccount(db, s.ctx, { domain: d, name: d, idempotencyId: idem("a") });
      if (r.ok && r.data) more.push(r.data.accountId);
    }
    let switched = false;
    const web = fakeWeb(db, s.ctx.ws, pagesFor("acme.example"), {
      onSearch: async () => {
        if (!switched) {
          switched = true;
          await switchStage(db!, s.ctx, { to: "pre_seed", idempotencyId: idem("sw") });
        }
      },
    });
    const out = await runBatch(db, { research: web.client, sources: web.sources, qx: web.qx, ...modelSeams() }, { ws: s.ctx.ws, accountIds: [s.accountId, ...more], nowMs: NOW });
    expect(out.stopped?.reason).toMatch(/stage/i);
    expect(out.done.length).toBeLessThanOrEqual(1);
    for (const id of more) expect(await count(db, "select 1 from criterion_checks where account_id = $1", [id])).toBe(0);
  });
});
