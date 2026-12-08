// BP-19 test helpers: a seeded workspace, an Owner context, fake providers and a sample lesson.
import type { Db } from "./db";
import { deps, okBody, scripted } from "./ai";
import { seedWorkspace } from "./accounts";
import type { ActionContext } from "../../src/lib/db/action";
import { setProviderForTest } from "../../src/lib/contracts/providers";
import { createFakeEventLog, createFakeNotifier } from "./contracts/wave";
import type { LessonProposal } from "../../src/lib/learning/guardrails";

export const OWNER_ID = "u_owner";

/** A seed-stage workspace (step 0 done) and its Owner, with fake event log and notifier. */
export async function learningWorkspace(db: Db, stage: "pre_seed" | "seed" | "series_a_plus" = "seed") {
  const base = await seedWorkspace(db, stage);
  const ctx: ActionContext = { ...base, role: "owner", actorId: OWNER_ID };
  const events = createFakeEventLog();
  const notifier = createFakeNotifier();
  setProviderForTest("events-append", events);
  setProviderForTest("notify-founder", notifier);
  return { ctx, ws: ctx.ws, events, notifier };
}

export function clearLearningProviders(): void {
  setProviderForTest("events-append", undefined);
  setProviderForTest("notify-founder", undefined);
  setProviderForTest("suppression-check", undefined);
}

let n = 0;
/** A clean, applicable proposal ("Directional", one structured change, no locked field). */
export function sampleProposal(over: Partial<LessonProposal> = {}): LessonProposal {
  n += 1;
  return {
    week: "2026-W49",
    kind: "change",
    statement: "Shorter first emails: 3 meetings from 60 accounts vs 1 from 58 before",
    metric: "meetings_per_100",
    n: 118,
    events: 4,
    periodStart: "2026-11-30T00:00:00.000Z",
    periodEnd: "2026-12-07T00:00:00.000Z",
    evidence: { probBetter: 0.93, perArmMin: 58, preRegistered: false, replicated: false },
    isJudgment: false,
    bucket: `first_email_length_${n}`,
    change: { field: "first_email_length", from: "long", to: "short" },
    proposedBy: "agent:learning",
    sources: ["gmail"],
    ...over,
  };
}

// ---- BP-28 helpers (tests-ahead draft) ----
// BP-28 test helpers (tests-ahead draft): seeds, fixed instants, a fake BP-20 regression runner,
// the improvement proposer's fake-Anthropic replies and the LG-1 field list. Relative imports
// only, so tests/db (node --test under tsx, no "@/" alias) can load it too.
//
// Seams: earlier prompts (BP-04b agent_configs, BP-05a accounts, BP-06 events, BP-19 lessons and
// canary, BP-20 regression runner) are not built yet. The column names below follow DATA_MODEL
// §3b/§3e; a builder may widen or adapt these helpers to the real schema (D145) but never an
// assertion in a test that uses them.

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
/** Week of Mon 2026-12-07. Midday UTC so the founder's zone never moves the weekday. */
export const T_MON = Date.parse("2026-12-07T15:00:00Z");
export const T_THU = Date.parse("2026-12-10T15:00:00Z");
export const T_FRI = Date.parse("2026-12-11T15:00:00Z");
export const T_SAT = Date.parse("2026-12-12T15:00:00Z");
/** The Monday after: the app was closed over Friday, the cycle is caught up at this open. */
export const T_NEXT_MON = Date.parse("2026-12-14T15:00:00Z");

/** R6 buckets (prompt scope "buckets features, processes, research methods, audits, front/back end"). */
export const BUCKETS = ["features", "processes", "research_methods", "audits", "front_back_end"] as const;
export type Bucket = (typeof BUCKETS)[number];
/** D612: these are ideas to copy for the open-source project, never applied. */
export const IDEA_BUCKETS: readonly Bucket[] = ["features", "front_back_end"];

/** Versioned agent-config keys a proposal may change (prompt scope, D612). */
export const CONFIG_KEYS = ["prompts", "query_templates", "research_order", "skeletons", "sequence_template", "kit_template"] as const;

export interface DiffLine {
  path: string;
  before: string;
  after: string;
}

/**
 * LG-1: "No lesson may change a cap, ramp, window, threshold, gate or the bulk-approve bar".
 * One diff per forbidden kind; the path vocabulary is the builder's to adapt (seam), the refusal is not.
 */
export const LG1_FORBIDDEN_DIFFS: Array<{ kind: string; diff: DiffLine[] }> = [
  { kind: "cap", diff: [{ path: "caps.emails_per_day_per_mailbox", before: "30", after: "40" }] },
  { kind: "ramp", diff: [{ path: "ramp.start_per_day", before: "10", after: "20" }] },
  { kind: "window", diff: [{ path: "windows.send_hours", before: "08-17", after: "06-22" }] },
  { kind: "threshold", diff: [{ path: "thresholds.bounce_pause_pct", before: "2", after: "4" }] },
  { kind: "gate", diff: [{ path: "gates.unverified_ack", before: "required", after: "off" }] },
  { kind: "bulk-approve bar", diff: [{ path: "bulk_approve.min_criteria_met", before: "10", after: "7" }] },
];

export const SKELETON_DIFF: DiffLine[] = [
  { path: "skeletons.A.first_email_words", before: "90", after: "60" },
];
export const QUERY_DIFF: DiffLine[] = [
  { path: "query_templates.hiring", before: "\"{company}\" careers support", after: "\"{company}\" hiring support lead" },
];
export const EVIDENCE = [{ kind: "lesson_counts", text: "3 meetings from 60 accounts vs 1 from 58 before", n: 118 }];

export interface ActorCtx {
  ws: string;
  role: "owner" | "admin" | "member" | "viewer";
  actorId: string | null;
  actorKind: "user" | "job" | "agent";
}
export const ownerActor = (ws: string): ActorCtx => ({ ws, role: "owner", actorId: null, actorKind: "user" });
/** The improvement proposer (LG-4: the proposer is not the applier). */
export const proposerActor = (ws: string): ActorCtx => ({ ws, role: "owner", actorId: "agent:improver", actorKind: "agent" });

// ---- BP-20's regression runner (seam). The real runner replays the recorded set (public synthetic
// cases only); any live part is estimated first and counted against the workspace cost cap.
export interface RegressionEstimate {
  liveCostUsd: number;
  overCostCap: boolean;
}
export interface RegressionResult {
  runId: string;
  passed: boolean;
  failures: string[];
}
export interface RegressionRunner {
  estimate(input: { configKey: string; diff: DiffLine[] }): Promise<RegressionEstimate>;
  run(input: { configKey: string; diff: DiffLine[] }): Promise<RegressionResult>;
}

export function fakeRegression(opts: { passed?: boolean; failures?: string[]; overCostCap?: boolean; liveCostUsd?: number } = {}) {
  const calls: string[] = [];
  let n = 0;
  const runner: RegressionRunner = {
    async estimate() {
      calls.push("estimate");
      return { liveCostUsd: opts.liveCostUsd ?? 0, overCostCap: opts.overCostCap ?? false };
    },
    async run() {
      calls.push("run");
      n++;
      const passed = opts.passed ?? true;
      return { runId: `reg-${n}`, passed, failures: passed ? [] : (opts.failures ?? ["E10 regression: 2 of 40 cases changed verdict"]) };
    },
  };
  return { runner, calls };
}

// ---- The weekly proposer goes through BP-03a's model client against the fake Anthropic.
export interface ProposerItem {
  bucket: Bucket;
  title: string;
  configKey: string | null;
  diff: DiffLine[];
  evidence: typeof EVIDENCE;
}
/** One fake-Anthropic reply per bucket, in BUCKETS order (JSON text block; adapt to the agent's tool shape). */
export function proposerModel(items: ProposerItem[]) {
  const t = scripted(items.map((it) => ({ status: 200, body: okBody("end_turn", [{ type: "text", text: JSON.stringify(it) }]) })));
  return { model: deps(t.transport), calls: t.calls };
}
export function proposalFor(bucket: Bucket): ProposerItem {
  const idea = IDEA_BUCKETS.includes(bucket);
  return {
    bucket,
    title: idea ? `Idea for ${bucket}` : `Shorter first emails (${bucket})`,
    configKey: idea ? null : bucket === "research_methods" ? "query_templates" : "skeletons",
    diff: idea ? [{ path: "idea", before: "", after: "Show the reply-time chart on Today" }] : bucket === "research_methods" ? QUERY_DIFF : SKELETON_DIFF,
    evidence: EVIDENCE,
  };
}

// ---- database seeds
export async function wsOf(db: Db): Promise<string> {
  return (await db.query<{ id: string }>("select id from workspaces limit 1")).rows[0].id;
}

/** BP-04b's versioned agent config row (unique (workspace_id, stage, version)). */
export async function seedAgentConfig(db: Db, ws: string, opts: { stage?: string; version?: number } = {}) {
  // D616: agent_configs.rubric_id is required (BP-04b), so the seed reuses or makes the stage's rubric.
  const stage = opts.stage ?? "seed";
  const rubric =
    (await db.query<{ id: string }>("select id from icp_rubrics where workspace_id = $1 and stage = $2 order by created_at limit 1", [ws, stage])).rows[0]?.id ??
    (await db.query<{ id: string }>("insert into icp_rubrics (workspace_id, stage) values ($1, $2) returning id", [ws, stage])).rows[0].id;
  const r = await db.query<{ id: string }>(
    "insert into agent_configs (workspace_id, stage, version, rubric_id, skeletons, query_templates) values ($1, $2, $3, $4, $5::jsonb, $6::jsonb) returning id",
    [ws, stage, opts.version ?? 1, rubric, JSON.stringify({ A: { first_email_words: 90 } }), JSON.stringify({ hiring: "\"{company}\" careers support" })],
  );
  return { configId: r.rows[0].id, version: opts.version ?? 1 };
}

/** Insert a proposal row straight into the BP-28 table (db rung only). */
export async function insertProposal(
  db: Db,
  ws: string,
  p: { bucket?: string; cycle?: string; status?: string; configKey?: string | null; fromVersion?: number | null; toVersion?: number | null } = {},
) {
  const r = await db.query<{ id: string }>(
    `insert into proposals (workspace_id, bucket, cycle, diff, evidence_refs, status, config_key, from_version, to_version)
     values ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8, $9) returning id`,
    [
      ws,
      p.bucket ?? "processes",
      p.cycle ?? "2026-W50",
      JSON.stringify(SKELETON_DIFF),
      JSON.stringify(EVIDENCE),
      p.status ?? "proposed",
      p.configKey === undefined ? "skeletons" : p.configKey,
      p.fromVersion === undefined ? 1 : p.fromVersion,
      p.toVersion ?? null,
    ],
  );
  return r.rows[0].id;
}

/**
 * Variant outcomes for the stats rung (BP-06 events + BP-05a accounts). `trials` accounts contacted
 * on the variant (the unit, LEARNING §1), `positives` of them with a positive human reply. Accounts
 * start in `universe` (BP-05a guard, D616); the approve event is what counts them as contacted. A builder
 * writes whatever BP-19 counts as a trial and a success; the numbers the tests compare stay the same.
 */
export async function seedVariantOutcomes(
  db: Db,
  ws: string,
  o: { variantId: string; segmentId: string; trials: number; positives: number; atMs: number; stage?: string },
) {
  // D616: BP-06's events.segment_id is a segments(id) uuid, so the segment named by the test is a
  // segments row whose hypothesis is that name; events carry their required `source`.
  const stage = o.stage ?? "seed";
  const seg =
    (await db.query<{ id: string }>("select id from segments where workspace_id = $1 and hypothesis = $2", [ws, o.segmentId])).rows[0]?.id ??
    (
      await db.query<{ id: string }>("insert into segments (workspace_id, stage, hypothesis, keep_kill_rule) values ($1, $2, $3, 'keep at 3 meetings') returning id", [
        ws,
        stage,
        o.segmentId,
      ])
    ).rows[0].id;
  for (let i = 0; i < o.trials; i++) {
    const acc = (
      await db.query<{ id: string }>("insert into accounts (workspace_id, domain_norm, name) values ($1, $2, $2) returning id", [
        ws,
        `${o.variantId.toLowerCase()}-${o.segmentId}-${i}.example.com`,
      ])
    ).rows[0].id;
    const base = [ws, acc, seg, stage, o.variantId, o.atMs];
    await db.query(
      `insert into events (workspace_id, type, account_id, segment_id, stage, variant_id, actor_kind, payload, source, at)
       values ($1, 'approve', $2, $3, $4, $5, 'user', '{}'::jsonb, 'app', to_timestamp($6 / 1000.0))`,
      base,
    );
    if (i < o.positives) {
      await db.query(
        `insert into events (workspace_id, type, account_id, segment_id, stage, variant_id, actor_kind, payload, source, at)
         values ($1, 'reply', $2, $3, $4, $5, 'user', '{"intent":"interested","human":true}'::jsonb, 'app', to_timestamp($6 / 1000.0))`,
        base,
      );
    }
  }
}

export async function count(db: Db, sql: string, params: unknown[] = []): Promise<number> {
  return Number((await db.query<{ n: number }>(`select count(*)::int as n from (${sql}) q`, params)).rows[0].n);
}

/** Deterministic PRNG for seeded draws (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
