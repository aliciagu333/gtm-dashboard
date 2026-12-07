/**
 * Agent 16, the step-0 pattern extractor (AGENTS §3 agent 16, F-S2-18). Once the founder has
 * named enough customers (seed: 3 best and 3 lost; Series A+: 3 closed-won deals), it asks the
 * model which facts the best (or won) customers share. It runs as the queued `step0_pattern`
 * job (confirmStep0Import queues one; a typed list queues one here), through the budgeted model
 * client (BP-03d reservation, kind "research").
 *
 * The answer is untrusted: it is parsed and checked against PatternOutputSchema in code, and
 * nothing is stored until the founder confirms the facts (STEP0.pattern.confirm). Facts the model
 * returns are shown as plain text only.
 */
import type { Db } from "../db/open";
import type { ActionContext } from "../db/action";
import type { Transport } from "../ai/client";
import type { CompanyStage } from "../contracts/stage-config";
import { callModelWithBudget } from "../cost/guarded";
import { enqueue, getJob, runJob } from "../jobs/queue";
import { recordDiagnostic } from "../db/diagnostics";
import { PatternOutputSchema } from "./schemas";
import { readStep0 } from "./step0";
import { readyForPattern, type Customer } from "./step0-rows";

export { readyForPattern } from "./step0-rows";

export const PATTERN_SCHEMA = "step0_pattern";
export const PATTERN_MAX_TOKENS = 1_024;

export const PATTERN_MESSAGES = {
  notReady: "Add enough customers first.",
  failed: "The agent couldn't find shared facts this time. Try again.",
  checks: "The agent's answer didn't pass its checks, so nothing was shown. Try again.",
} as const;

export interface PatternDeps {
  transport: Transport;
  nowMs: () => number;
  sleep: (ms: number) => Promise<void>;
  zone: string;
}

export type PatternOutcome = { ok: true; facts: string[] } | { ok: false; message: string };

const SYSTEM = [
  "You find what a founder's best customers have in common, so an outbound agent can look for more like them.",
  "You get the founder's list of customers. Return only facts most of the best customers share and the lost ones mostly do not.",
  "Each fact is one short plain sentence a founder can check. No guesses about one company. No scores or percentages.",
  'Answer with JSON only: {"facts":[{"text":"..."}]} with 1 to 8 facts.',
].join(" ");

function promptFor(stage: CompanyStage, customers: Customer[]): string {
  const line = (c: Customer) => `- ${c.name}${c.domain && c.domain !== c.name ? ` (${c.domain})` : ""}`;
  const of = (k: Customer["kind"]) => customers.filter((c) => c.kind === k).slice(0, 50).map(line).join("\n");
  return stage === "series_a_plus"
    ? `Closed-won deals:\n${of("won")}`
    : `Best customers:\n${of("best")}\n\nLost customers:\n${of("lost")}`;
}

/** Parse and check the model's text (AI-08/09/10): JSON, the schema, plain unique facts. */
export function parsePatternAnswer(text: string | null): string[] | null {
  if (!text) return null;
  const body = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    return null;
  }
  const parsed = PatternOutputSchema.safeParse(raw);
  if (!parsed.success) return null;
  const seen = new Set<string>();
  const facts: string[] = [];
  for (const f of parsed.data.facts) {
    const key = f.text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    facts.push(f.text);
  }
  return facts.length ? facts : null;
}

async function patternJobId(db: Db, ws: string, stage: CompanyStage, nowMs: number): Promise<string> {
  const open = await db.query<{ id: string }>(
    `select id from jobs where workspace_id = $1 and kind = 'step0_pattern' and status in ('queued','retrying')
      order by created_at desc limit 1`,
    [ws],
  );
  if (open.rows[0]) return open.rows[0].id;
  const r = await enqueue(db, { ws, kind: "step0_pattern", payload: { stage, requestedAtMs: nowMs }, runAfterMs: nowMs });
  return r.jobId;
}

/** Runs agent 16 on the saved list and returns the facts for the founder to confirm (unsaved). */
export async function findSharedFacts(db: Db, ctx: ActionContext, deps: PatternDeps): Promise<PatternOutcome> {
  const { stage, payload } = await readStep0(db, ctx.ws);
  const customers = payload.customers ?? [];
  if (!stage || !readyForPattern(stage, customers)) return { ok: false, message: PATTERN_MESSAGES.notReady };
  const job = await getJob(db, await patternJobId(db, ctx.ws, stage, deps.nowMs()));
  let outcome: PatternOutcome = { ok: false, message: PATTERN_MESSAGES.failed };
  await runJob(
    db,
    job,
    async () => {
      const res = await callModelWithBudget(
        {
          tier: "mid",
          system: SYSTEM,
          messages: [{ role: "user", content: promptFor(stage, customers) }],
          maxTokens: PATTERN_MAX_TOKENS,
          schemaName: PATTERN_SCHEMA,
        },
        { transport: deps.transport, nowMs: deps.nowMs, sleep: deps.sleep, db, ws: ctx.ws, kind: "research", zone: deps.zone },
      );
      if (res.outcome !== "ok") {
        outcome = { ok: false, message: res.errorCode === "cost_cap" && res.message ? res.message : PATTERN_MESSAGES.failed };
        return;
      }
      const facts = parsePatternAnswer(res.text);
      if (!facts) {
        await recordDiagnostic(db.raw, { code: "research.pattern_output_refused", context: { stage } });
        outcome = { ok: false, message: PATTERN_MESSAGES.checks };
        return;
      }
      outcome = { ok: true, facts };
    },
    { nowMs: deps.nowMs() },
  );
  return outcome;
}
