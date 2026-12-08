/**
 * BP-28 app glue: what Accounts → Lessons reads for proposals, the changelog and variants, the
 * regression runner the app passes to Approve, and the e2e seed (window.__GTM_E2E__ only).
 *
 * The regression runner fails closed (D616): BP-20's recorded set runs in CI, not in the browser,
 * so until a browser runner is registered every config proposal shows Approve disabled with the
 * reason. Only the e2e seed registers per-proposal outcomes.
 */
import type { Db } from "@/lib/db/open";
import { nowMs as clockNowMs } from "@/lib/clock";
import type { ActionContext } from "@/lib/db/action";
import type { DiffLine } from "@/lib/proposals/rules";
import type { ProposalCheck, ProposalView, RegressionRunner } from "@/lib/proposals/store";
import type { ChangelogRow } from "@/lib/proposals/changelog";
import type { VariantDetail } from "@/lib/learning/variant-detail";

export const REGRESSION_UNAVAILABLE = "The safety check can't run in this browser yet, so this change can't be approved here.";

type Outcome = "pass" | "fail" | "over_cost_cap";
let fixture: Map<string, Outcome> | null = null;
let runs = 0;

/** e2e only: the regression outcome per proposal title. */
export function setRegressionFixture(map: Record<string, Outcome>): void {
  fixture = new Map(Object.entries(map));
}

/** The runner Approve uses: the e2e fixture when one is set, else fail closed. */
export function appRegression(titleOf: (input: { configKey: string; diff: DiffLine[] }) => string | null): RegressionRunner {
  return {
    async estimate(input) {
      const o = fixture?.get(titleOf(input) ?? "") ?? null;
      return o === "over_cost_cap" ? { liveCostUsd: 3.4, overCostCap: true } : { liveCostUsd: 0, overCostCap: false };
    },
    async run(input) {
      const o = fixture?.get(titleOf(input) ?? "") ?? null;
      runs++;
      if (o === "pass") return { runId: `e2e-reg-${runs}`, passed: true, failures: [] };
      if (o === "fail") return { runId: `e2e-reg-${runs}`, passed: false, failures: ["E10 regression: 2 of 40 cases changed verdict"] };
      return { runId: `unavailable-${runs}`, passed: false, failures: [REGRESSION_UNAVAILABLE] };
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

/** A runner that knows which proposal it is checking (the fixture is keyed by title). */
export function runnerFor(title: string): RegressionRunner {
  return appRegression(() => title);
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
    const check = v.status === "proposed" && v.applicable ? await checkProposal(db, ws, v.id, { regression: runnerFor(v.title) }) : null;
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
    if (id) await approveProposal(db, owner, { proposalId: id, nowMs, idempotencyId: `e2e.bp28.apply:${id}` }, { regression: runnerFor(title) });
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
