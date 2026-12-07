/**
 * Step 0 (F-S2-18, STAGE_PLAYBOOKS §2, SCREENS_SPEC §2 step 4): what the founder tells the
 * agents before any research runs, one row per stage in step0_inputs.
 * - Pre-seed: a hypothesis (customer type, problem, evidence) and its keep/kill rule; saving it
 *   completes step 0 and opens the segment it describes.
 * - Seed: 3–5 best and 3 lost customers (typed or CSV), then the shared facts agent 16 found,
 *   confirmed or removed by the founder.
 * - Series A+: at least 3 closed-won deals (typed or CSV), then the closed-won pattern.
 * Confirming the facts completes step 0 and makes a new config version (source "step0").
 * The database refuses a research job while the current stage's step 0 is open (migration v11),
 * so this module's checks are the friendly message, not the only guard.
 */
import type { Db } from "../db/open";
import type { PgClient } from "../db/client";
import { runAction, type ActionContext, type ActionResult } from "../db/action";
import type { CompanyStage } from "../contracts/stage-config";
import type { SetupStepRegistry } from "../contracts/setup-steps";
import { readCurrentStage } from "../stage/config";
import { bumpConfigVersion } from "../stage/actions";
import { jobKey, CURRENT_JOB_SCHEMA_VERSION } from "../jobs/queue";
import { parseCsv } from "../import/csv";
import { now } from "../clock";
import { normalizeDomain } from "./domain";

export const STEP0_MESSAGES = {
  customerType: "Say which kind of customer you think has this problem.",
  problem: "Say what problem they have.",
  evidence: "Say what makes you think so.",
  keepKillRule: "Add a keep/kill rule: when will you keep this idea, and when will you rethink it?",
  nameOrDomain: "Enter the company's name or website.",
  kind: "That list isn't part of step 0 at your stage.",
  duplicate: "Already added",
  stage: "Pick your stage first.",
  notEnoughSeed: "Add at least 3 best customers and 3 lost ones first.",
  notEnoughWon: "Add at least 3 closed-won deals first.",
  noFacts: "Confirm at least one shared fact.",
  preseedFacts: "At pre-seed, step 0 is your hypothesis.",
  preview: "That import preview has closed. Pick the file again.",
  empty: "No rows in that file could be used.",
} as const;

export type CustomerKind = "best" | "lost" | "won";

interface Customer {
  kind: CustomerKind;
  name: string;
  domain: string | null;
}

interface Step0Payload {
  hypothesis?: { customerType: string; problem: string; evidence: string; keepKillRule: string };
  customers?: Customer[];
  facts?: string[];
}

const KINDS_FOR: Record<CompanyStage, CustomerKind[]> = {
  pre_seed: [],
  seed: ["best", "lost"],
  series_a_plus: ["won"],
};

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t.length > 0 && t.length <= max ? t : null;
};

async function readPayload(db: Db | PgClient, ws: string, stage: CompanyStage): Promise<Step0Payload> {
  const r = await db.query<{ payload: Step0Payload }>("select payload from step0_inputs where workspace_id = $1 and stage = $2", [ws, stage]);
  return r.rows[0]?.payload ?? {};
}

/** Insert or replace this stage's payload; `complete` stamps completed_at (never clears it). */
async function writePayload(tx: PgClient, ws: string, stage: CompanyStage, payload: Step0Payload, complete: boolean): Promise<void> {
  await tx.query(
    `insert into step0_inputs (workspace_id, stage, payload, completed_at)
     values ($1, $2, $3::jsonb, case when $4 then now() else null end)
     on conflict (workspace_id, stage) do update
       set payload = excluded.payload,
           completed_at = coalesce(step0_inputs.completed_at, excluded.completed_at)`,
    [ws, stage, JSON.stringify(payload), complete],
  );
}

/** True when the workspace's current stage has a completed step 0 (same rule as the trigger). */
export async function isStep0Done(db: Db, ws: string): Promise<boolean> {
  const r = await db.query<{ d: boolean }>("select step0_done($1) as d", [ws]);
  return r.rows[0]?.d === true;
}

/** Step 0 in the setup wizard: after the sales-cycle question (35), before step 5 (50). */
export function registerStep0(registry: SetupStepRegistry, db: Db): void {
  registry.register({ id: "step0", order: 40, home: "BP-05a", isDone: (ctx) => isStep0Done(db, ctx.ws) });
}

// --- pre-seed ------------------------------------------------------------------------------

export interface HypothesisInput {
  customerType: string;
  problem: string;
  evidence: string;
  keepKillRule: string;
  idempotencyId: string;
}

/** STEP0.preseed.save: the hypothesis and its keep/kill rule; completes pre-seed step 0. */
export async function saveHypothesis(db: Db, ctx: ActionContext, input: HypothesisInput): Promise<ActionResult<{ segmentId: string }>> {
  const stage = await readCurrentStage(db, ctx.ws);
  return runAction(db, ctx, {
    name: "step0.hypothesis.save",
    idempotencyId: input.idempotencyId,
    input,
    validate: () => {
      if (stage !== "pre_seed") return stage ? STEP0_MESSAGES.kind : STEP0_MESSAGES.stage;
      if (!text(input.customerType, 300)) return STEP0_MESSAGES.customerType;
      if (!text(input.problem, 600)) return STEP0_MESSAGES.problem;
      if (!text(input.evidence, 1000)) return STEP0_MESSAGES.evidence;
      if (!text(input.keepKillRule, 1000)) return STEP0_MESSAGES.keepKillRule;
      return true;
    },
    run: async (tx) => {
      const h = {
        customerType: input.customerType.trim(),
        problem: input.problem.trim(),
        evidence: input.evidence.trim(),
        keepKillRule: input.keepKillRule.trim(),
      };
      await writePayload(tx, ctx.ws, "pre_seed", { hypothesis: h }, true);
      const seg = await tx.query<{ id: string }>(
        `insert into segments (workspace_id, stage, hypothesis, keep_kill_rule)
         values ($1, 'pre_seed', $2, $3) returning id`,
        [ctx.ws, `${h.customerType}: ${h.problem}`, h.keepKillRule],
      );
      return { segmentId: seg.rows[0].id };
    },
  });
}

// --- seed and Series A+: customers ----------------------------------------------------------

function customerOf(kind: CustomerKind, nameOrDomain: string): Customer | null {
  const t = text(nameOrDomain, 300);
  if (!t) return null;
  const domain = /[.]/.test(t) && !/\s/.test(t) ? normalizeDomain(t) : null;
  return { kind, name: domain ?? t, domain };
}

const sameCustomer = (a: Customer, b: Customer) =>
  a.domain !== null || b.domain !== null ? a.domain === b.domain : a.name.toLowerCase() === b.name.toLowerCase();

export interface AddCustomerInput {
  kind: CustomerKind;
  nameOrDomain: string;
  idempotencyId: string;
}

/** STEP0.seed.add: one best, lost or closed-won customer. A duplicate is "Already added". */
export async function addStep0Customer(db: Db, ctx: ActionContext, input: AddCustomerInput): Promise<ActionResult<{ count: number }>> {
  const stage = await readCurrentStage(db, ctx.ws);
  const c = customerOf(input.kind, input.nameOrDomain);
  const existing = stage ? ((await readPayload(db, ctx.ws, stage)).customers ?? []) : [];
  return runAction(db, ctx, {
    name: "step0.customer.add",
    idempotencyId: input.idempotencyId,
    input,
    subject: c?.domain ?? undefined,
    validate: () => {
      if (!stage) return STEP0_MESSAGES.stage;
      if (!KINDS_FOR[stage].includes(input.kind)) return STEP0_MESSAGES.kind;
      if (!c) return STEP0_MESSAGES.nameOrDomain;
      if (existing.some((x) => sameCustomer(x, c))) return STEP0_MESSAGES.duplicate;
      return true;
    },
    run: async (tx) => {
      const payload = await readPayload(tx, ctx.ws, stage!);
      const customers = [...(payload.customers ?? []), c!];
      await writePayload(tx, ctx.ws, stage!, { ...payload, customers }, false);
      return { count: customers.length };
    },
  });
}

// --- the shared facts (agent 16) ------------------------------------------------------------

function enoughCustomers(stage: CompanyStage, customers: Customer[]): true | string {
  const n = (k: CustomerKind) => customers.filter((c) => c.kind === k).length;
  if (stage === "seed") return n("best") >= 3 && n("lost") >= 3 ? true : STEP0_MESSAGES.notEnoughSeed;
  if (stage === "series_a_plus") return n("won") >= 3 ? true : STEP0_MESSAGES.notEnoughWon;
  return STEP0_MESSAGES.preseedFacts;
}

export interface PatternInput {
  /** The facts agent 16 found; `confirmed: false` is "Not true" and removes the fact. */
  facts: { text: string; confirmed: boolean }[];
  idempotencyId: string;
}

/** STEP0.pattern.confirm: saves the confirmed facts, completes step 0, bumps the config version. */
export async function confirmPattern(db: Db, ctx: ActionContext, input: PatternInput): Promise<ActionResult<{ version: number }>> {
  const stage = await readCurrentStage(db, ctx.ws);
  const customers = stage ? ((await readPayload(db, ctx.ws, stage)).customers ?? []) : [];
  const facts = Array.isArray(input.facts) ? input.facts.filter((f) => f && f.confirmed === true && text(f.text, 500)).map((f) => f.text.trim()) : [];
  return runAction(db, ctx, {
    name: "step0.pattern.confirm",
    idempotencyId: input.idempotencyId,
    input,
    validate: () => {
      if (!stage) return STEP0_MESSAGES.stage;
      const enough = enoughCustomers(stage, customers);
      if (enough !== true) return enough;
      return facts.length > 0 ? true : STEP0_MESSAGES.noFacts;
    },
    run: async (tx) => {
      const payload = await readPayload(tx, ctx.ws, stage!);
      await writePayload(tx, ctx.ws, stage!, { ...payload, facts: [...new Set(facts)] }, true);
      return { version: await bumpConfigVersion(tx, ctx.ws, stage!, "step0") };
    },
  });
}

// --- CSV import (STEP0.import.csv / STEP0.import.confirm) -----------------------------------

interface Preview {
  ws: string;
  stage: CompanyStage;
  kind: CustomerKind;
  rows: Customer[];
}

/** Previews live in memory only: nothing is saved until Confirm (and Cancel drops it). */
const previews = new Map<string, Preview>();

const pick = (row: Record<string, string>, keys: string[]): string => {
  for (const [k, v] of Object.entries(row)) if (keys.includes(k.trim().toLowerCase()) && v.trim()) return v;
  return "";
};

export interface ImportPreview {
  previewId: string;
  accepted: number;
  rejected: { line: number; reason: string }[];
}

/** Reads the file (streamed) and reports accepted and rejected rows; saves nothing. */
export async function previewStep0Import(
  db: Db,
  ctx: ActionContext,
  input: { kind: CustomerKind; file: Blob | ReadableStream<Uint8Array> },
): Promise<ActionResult<ImportPreview>> {
  if (ctx.role !== "owner") return { ok: false, code: "forbidden", message: "You don't have permission to do that." };
  const stage = await readCurrentStage(db, ctx.ws);
  if (!stage) return { ok: false, code: "invalid", message: STEP0_MESSAGES.stage };
  if (!KINDS_FOR[stage].includes(input.kind)) return { ok: false, code: "invalid", message: STEP0_MESSAGES.kind };
  const parsed = await parseCsv(input.file);
  if (parsed.refused) return { ok: false, code: "invalid", message: parsed.reason };
  const existing = (await readPayload(db, ctx.ws, stage)).customers ?? [];
  const rejected = [...parsed.rejected];
  const rows: Customer[] = [];
  parsed.rows.forEach((row, i) => {
    const line = i + 2; // the header is line 1
    const domain = pick(row, ["domain", "website", "url", "site"]);
    const name = pick(row, ["name", "company", "company name", "account"]);
    // A formula-looking name is kept as typed text (SEC-32): it is never evaluated here, and the
    // shared CSV writer neutralises it on export.
    const c = customerOf(input.kind, domain || name);
    if (!c) {
      rejected.push({ line, reason: "No company name or website in this row." });
      return;
    }
    if (domain && !c.domain) {
      rejected.push({ line, reason: "The website in this row doesn't look right." });
      return;
    }
    const named = name.trim() ? { ...c, name: name.trim().slice(0, 300) } : c;
    if ([...existing, ...rows].some((x) => sameCustomer(x, named))) {
      rejected.push({ line, reason: STEP0_MESSAGES.duplicate });
      return;
    }
    rows.push(named);
  });
  const previewId = crypto.randomUUID();
  previews.set(previewId, { ws: ctx.ws, stage, kind: input.kind, rows });
  return { ok: true, applied: false, data: { previewId, accepted: rows.length, rejected: rejected.sort((a, b) => a.line - b.line) } };
}

/** Saves the previewed rows once (a second Confirm adds nothing) and starts agent 16. */
export async function confirmStep0Import(
  db: Db,
  ctx: ActionContext,
  input: { previewId: string; idempotencyId: string },
): Promise<ActionResult<{ saved: number }>> {
  const p = previews.get(input.previewId);
  return runAction(db, ctx, {
    name: "step0.import.confirm",
    idempotencyId: input.idempotencyId,
    input: { previewId: input.previewId },
    validate: () => (!p || p.ws !== ctx.ws ? STEP0_MESSAGES.preview : p.rows.length === 0 ? STEP0_MESSAGES.empty : true),
    run: async (tx) => {
      previews.delete(input.previewId);
      const payload = await readPayload(tx, ctx.ws, p!.stage);
      const have = payload.customers ?? [];
      const add = p!.rows.filter((c) => !have.some((x) => sameCustomer(x, c)));
      await writePayload(tx, ctx.ws, p!.stage, { ...payload, customers: [...have, ...add] }, false);
      await enqueuePatternJob(tx, ctx.ws, p!.stage);
      return { saved: add.length };
    },
  });
}

/** Cancel: the preview is dropped; nothing was or is saved. */
export async function cancelStep0Import(_db: Db, ctx: ActionContext, input: { previewId: string }): Promise<void> {
  const p = previews.get(input.previewId);
  if (p && p.ws === ctx.ws) previews.delete(input.previewId);
}

/** Agent 16 (step-0 pattern extractor) runs as a BP-03a job on the saved customers. */
async function enqueuePatternJob(tx: PgClient, ws: string, stage: CompanyStage): Promise<void> {
  const payload = { stage, requestedAt: now().toISOString() };
  await tx.query(
    `insert into jobs (workspace_id, kind, payload, schema_version, idempotency_key, run_after, status, attempts, max_attempts)
     values ($1, 'step0_pattern', $2::jsonb, $3, $4, now(), 'queued', 0, 3)
     on conflict (workspace_id, idempotency_key) do nothing`,
    [ws, JSON.stringify(payload), CURRENT_JOB_SCHEMA_VERSION, jobKey("step0_pattern", ws, payload)],
  );
}

/** The saved step-0 inputs for the current stage (screens and agent 16 read this). */
export async function readStep0(db: Db, ws: string): Promise<{ stage: CompanyStage | null; payload: Step0Payload; done: boolean }> {
  const stage = await readCurrentStage(db, ws);
  if (!stage) return { stage, payload: {}, done: false };
  return { stage, payload: await readPayload(db, ws, stage), done: await isStep0Done(db, ws) };
}
