/**
 * BP-28 app glue: what Accounts → Lessons reads for proposals, the changelog and variants, the
 * regression runner the app passes to Approve, and the e2e seed (window.__GTM_E2E__ only).
 *
 * The regression runner is BP-20's recorded set replayed in this browser (D557, replacing D616's
 * fail-closed stand-in): no model call; a prompt change's live part is estimated against today's
 * cost cap and, with no live runner here, fails closed. The e2e seed can force a failing or
 * over-the-cap outcome per proposal title; a passing outcome always comes from the real replay.
 */
import type { Db } from "@/lib/db/open";
import { nowMs as clockNowMs } from "@/lib/clock";
import type { ActionContext } from "@/lib/db/action";
import type { DiffLine } from "@/lib/proposals/rules";
import type { ProposalCheck, ProposalView, RegressionRunner } from "@/lib/proposals/store";
import type { ChangelogRow } from "@/lib/proposals/changelog";
import type { VariantDetail } from "@/lib/learning/variant-detail";
import { budgetStatus } from "@/lib/cost/reservation";
import { browserRegression } from "@/lib/evals/browser-regression";
import { founderZone } from "./cost-view";

type Outcome = "pass" | "fail" | "over_cost_cap";
let fixture: Map<string, Outcome> | null = null;
let runs = 0;

/** e2e only: force a failing or over-the-cap outcome per proposal title ("pass" uses the real replay). */
export function setRegressionFixture(map: Record<string, Outcome>): void {
  fixture = new Map(Object.entries(map));
}

export interface RegressionEnv {
  db: Db;
  ws: string;
  nowMs?: () => number;
  zone?: string;
}

/** What is left of today's cost cap (0 while spending is paused). */
async function capLeftUsd(env: RegressionEnv): Promise<number> {
  const st = await budgetStatus(env.db, env.ws, { nowMs: (env.nowMs ?? clockNowMs)(), zone: env.zone ?? founderZone() });
  return st.spendPaused ? 0 : Math.max(0, st.capUsd - st.spentUsd);
}

/** The runner Approve uses: BP-20's recorded set replayed here, unless an e2e fixture forces a failure. */
export function appRegression(titleOf: (input: { configKey: string; diff: DiffLine[] }) => string | null, env: RegressionEnv): RegressionRunner {
  const real = browserRegression({ capLeftUsd: () => capLeftUsd(env) });
  const forced = (input: { configKey: string; diff: DiffLine[] }) => {
    const o = fixture?.get(titleOf(input) ?? "") ?? null;
    return o === "pass" ? null : o;
  };
  return {
    async estimate(input) {
      return forced(input) === "over_cost_cap" ? { liveCostUsd: 3.4, overCostCap: true } : real.estimate(input);
    },
    async run(input) {
      if (forced(input) === "fail") return { runId: `e2e-reg-${++runs}`, passed: false, failures: ["E10 regression: 2 of 40 cases changed verdict"] };
      return real.run(input);
    },
  };
}

export interface ProposalCard extends ProposalView {
  check: ProposalCheck | null;
}

export interface VariantRow extends VariantDetail {
  label: string;
}

export interface LearningExtrasView {
  proposals: ProposalCard[];
  changelog: ChangelogRow[];
  variants: VariantRow[];
}

/** A runner that knows which proposal it is checking (the e2e fixture is keyed by title). */
export function runnerFor(title: string, env: RegressionEnv): RegressionRunner {
  return appRegression(() => title, env);
}

export async function loadLearningExtras(db: Db, ws: string, opts: { nowMs: number; locale: string }): Promise<LearningExtrasView> {
  const [{ listProposals, checkProposal }, { listChangelog }, { variantDigest, variantDetail }, { syncProposalCanaries }] = await Promise.all([
    import("@/lib/proposals/store"),
    import("@/lib/proposals/changelog"),
    import("@/lib/learning/variant-detail"),
    import("@/lib/proposals/canary-link"),
  ]);
  await syncProposalCanaries(db, ws, opts.nowMs);
  const views = await listProposals(db, ws, { nowMs: opts.nowMs });
  const proposals: ProposalCard[] = [];
  for (const v of views) {
    const check = v.status === "proposed" && v.applicable ? await checkProposal(db, ws, v.id, { regression: runnerFor(v.title, { db, ws, nowMs: () => opts.nowMs }) }) : null;
    proposals.push({ ...v, check });
  }
  const changelog = await listChangelog(db, ws, { limit: 20 });
  const digest = await variantDigest(db, ws, { nowMs: opts.nowMs, locale: opts.locale });
  const labels = await segmentLabels(db, ws);
  const variants: VariantRow[] = [];
  for (const v of digest.variants.slice(0, 20)) {
    const d = await variantDetail(db, ws, { variantId: v.variantId, segmentId: v.segment, segmentLabel: labels.get(v.segment) ?? v.segment, nowMs: opts.nowMs, locale: opts.locale });
    variants.push({ ...d, label: `Variant ${v.variantId}` });
  }
  return { proposals, changelog, variants: [...variants, ...seededVariants(opts.locale)] };
}

async function segmentLabels(db: Db, ws: string): Promise<Map<string, string>> {
  try {
    const r = await db.query<{ id: string; label: string }>("select id::text as id, hypothesis as label from segments where workspace_id = $1", [ws]);
    return new Map(r.rows.map((x) => [x.id, x.label]));
  } catch {
    return new Map();
  }
}

// ---------- e2e seed ----------

interface SeedProposal {
  bucket: string;
  title: string;
  configKey: string | null;
  diff: DiffLine[];
  evidence: string;
  regression?: Outcome;
}
export interface Bp28Seed {
  proposals?: SeedProposal[];
  applied?: { title: string };
  variants?: Array<{ id: string; segment: string; trials: number; positives: number }>;
}

let variantFixture: Array<{ id: string; segment: string; trials: number; positives: number }> = [];

/** e2e only (D616): BP-06's learning log isn't there yet, so seeded variants are counts kept in memory. */
function seededVariants(locale: string): VariantRow[] {
  if (!variantFixture.length) return [];
  // Same function as the digest (BP-19's posteriorSummary through variant-detail's rules).
  return variantFixture.map((v) => ({ ...fixtureDetail(v, locale), label: `Variant ${v.id}` }));
}
let fixtureDetail: (v: { id: string; segment: string; trials: number; positives: number }, locale: string) => VariantDetail = () => {
  throw new Error("variant fixture not loaded");
};

const CYCLE = "2026-W50";

export async function seedLearningExtrasForE2E(db: Db, ws: string, seed: Bp28Seed): Promise<void> {
  const { createProposal, approveProposal } = await import("@/lib/proposals/store");
  const owner: ActionContext = { ws, role: "owner", actorId: null };
  const agent: ActionContext = { ws, role: "owner", actorId: "agent:improver" };
  const outcomes: Record<string, Outcome> = {};
  // A config to change: the stage's version 1 (BP-04b) when setup made none.
  const has = await db.query("select 1 from agent_configs where workspace_id = $1 limit 1", [ws]);
  if (!has.rows.length) {
    await db.writeOnce(`e2e.bp28.config:${ws}`, async (tx) => {
      const rub = await tx.query<{ id: string }>("insert into icp_rubrics (workspace_id, stage) values ($1, 'seed') returning id", [ws]);
      await tx.query("insert into agent_configs (workspace_id, stage, version, rubric_id, skeletons) values ($1, 'seed', 1, $2, $3::jsonb)", [
        ws,
        rub.rows[0].id,
        JSON.stringify({ A: { first_email_words: 90, opening: "question" } }),
      ]);
    });
  }
  const nowMs = clockNowMs();
  const make = async (p: SeedProposal, cycle: string) => {
    const exists = await db.query<{ id: string }>("select id::text as id from proposals where workspace_id = $1 and bucket = $2 and cycle = $3", [ws, p.bucket, cycle]);
    if (exists.rows.length) return exists.rows[0].id;
    const r = await createProposal(db, agent, {
      bucket: p.bucket,
      cycle,
      title: p.title,
      configKey: p.configKey,
      diff: p.diff,
      evidence: [{ kind: "lesson_counts", text: p.evidence }],
      nowMs,
    });
    return r.ok && r.data ? r.data.id : null;
  };
  if (seed.applied) {
    const title = seed.applied.title;
    outcomes[title] = "pass";
    setRegressionFixture(outcomes);
    const id = await make(
      {
        bucket: "processes",
        title,
        configKey: "skeletons",
        diff: [{ path: "skeletons.A.first_email_words", before: "90", after: "60" }],
        evidence: "3 meetings from 60 accounts vs 1 from 58 before",
      },
      "2026-W49",
    );
    if (id) await approveProposal(db, owner, { proposalId: id, nowMs, idempotencyId: `e2e.bp28.apply:${id}` }, { regression: runnerFor(title, { db, ws }) });
  }
  for (const p of seed.proposals ?? []) {
    if (p.regression) outcomes[p.title] = p.regression;
    await make(p, CYCLE);
  }
  setRegressionFixture(outcomes);
  if (seed.variants?.length) {
    const { posteriorSummary } = await import("@/lib/learning/stats");
    fixtureDetail = (v, locale) => {
      const s = posteriorSummary({ trials: v.trials, events: v.positives, locale });
      const display = s.display.tier === "percent" ? "percent_range" : s.display.tier === "range" ? "counts_range" : "too_early";
      return {
        variantId: v.id,
        segment: v.segment,
        n: s.n,
        events: s.events,
        mean: s.mean,
        low90: s.low90,
        high90: s.high90,
        display,
        pointPct: display === "percent_range" ? Math.round(s.mean * 1000) / 10 : null,
        text: s.display.text,
      };
    };
    variantFixture = seed.variants;
  }
}
