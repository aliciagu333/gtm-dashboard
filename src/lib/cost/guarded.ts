/**
 * The budgeted model call (BP-03d, GC-G3, bugs AI-15/16/21). Every agent that spends the
 * founder's money calls Claude through callModelWithBudget, which:
 *   1. refuses before any HTTP call when the run's step cap or wall-clock cap is used up;
 *   2. reserves the call's worst-case cost (estimate.ts) against today's cap for its job kind,
 *      and refuses with a plain sentence when it would not fit;
 *   3. reserves again before every extra billed turn inside the call (pause_turn, token retry);
 *   4. settles the reservation to the real cost from the usage fields, or releases it when
 *      nothing was billed;
 *   5. on an Anthropic spend-limit error (never retried by the client) pauses the stoppable kinds
 *      for the rest of the day; a later successful call lifts that pause.
 */
import { callModel, type CallModelDeps, type CallModelRequest, type Transport } from "../ai/client";
import { modelForTier, MODEL_REGISTRY } from "../ai/registry";
import type { ModelResult } from "../ai/types";
import { emptyUsage } from "../ai/types";
import type { Db } from "../db/open";
import { countInputTokens, worstCaseCallUsd } from "./estimate";
import {
  clearSpendPaused,
  markSpendPaused,
  release,
  reserve,
  settle,
  type JobKind,
} from "./reservation";

export interface BudgetedRequest extends CallModelRequest {
  /** Web searches this call may make (its tool's max_uses); each is reserved at $0.01. */
  webSearches?: number;
  /** Known input tokens (e.g. already counted); otherwise counted or bounded here. */
  inputTokens?: number;
}

export interface BudgetDeps extends CallModelDeps {
  db: Db;
  ws: string;
  kind: JobKind;
  zone: string;
  runBudget?: RunBudget;
  /** Transport for count_tokens (AI-25); without it the conservative char bound is used. */
  countTransport?: Transport;
  runId?: string | null;
}

/** A hard step cap and wall-clock cap for one agent run (AI-21). */
export class RunBudget {
  private calls = 0;
  readonly maxCalls: number;
  readonly maxWallMs: number;
  readonly startedAtMs: number;

  constructor(opts: { maxCalls: number; maxWallMs: number; startedAtMs: number }) {
    this.maxCalls = opts.maxCalls;
    this.maxWallMs = opts.maxWallMs;
    this.startedAtMs = opts.startedAtMs;
  }

  /** Null if another call may run (and counts it), else the reason code. */
  take(nowMs: number): "run_step_cap" | "run_time_cap" | null {
    if (nowMs - this.startedAtMs > this.maxWallMs) return "run_time_cap";
    if (this.calls >= this.maxCalls) return "run_step_cap";
    this.calls++;
    return null;
  }
}

const RUN_CAP_MESSAGES = {
  run_step_cap: "This run made as many AI calls as one run may. It stopped so it can't keep spending; a person needs to look at it.",
  run_time_cap: "This run went on longer than one run may. It stopped so it can't keep spending; a person needs to look at it.",
} as const;

function refused(model: string, errorCode: string, message: string): ModelResult {
  return {
    outcome: "error",
    text: null,
    blocks: [],
    stopReason: null,
    stopDetails: null,
    usage: emptyUsage(),
    model,
    requestId: null,
    attempts: 0,
    costUsd: 0,
    errorCode,
    message,
    tokenRetries: 0,
    toolUseDropped: false,
  };
}

export async function callModelWithBudget(req: BudgetedRequest, deps: BudgetDeps): Promise<ModelResult> {
  const model = modelForTier(req.tier, deps.registry ?? MODEL_REGISTRY).id;
  const now = deps.nowMs();

  const capped = deps.runBudget?.take(now) ?? null;
  if (capped) return refused(model, capped, RUN_CAP_MESSAGES[capped]);

  const inputTokens =
    req.inputTokens ??
    (await countInputTokens({ model, system: req.system, messages: req.messages, tools: req.tools }, { transport: deps.countTransport }))
      .tokens;
  const turnUsd = (maxTokens: number) => worstCaseCallUsd({ model, inputTokens, maxTokens, webSearches: req.webSearches });

  const base = { ws: deps.ws, kind: deps.kind, nowMs: now, zone: deps.zone, runId: deps.runId ?? null };
  const first = await reserve(deps.db, { ...base, usd: turnUsd(req.maxTokens) });
  if (!first.ok) return refused(model, first.code, first.message);
  const held: string[] = [first.ledgerId];

  const reserveTurn: NonNullable<CallModelDeps["reserveTurn"]> = async (turn) => {
    const r = await reserve(deps.db, { ...base, nowMs: deps.nowMs(), usd: turnUsd(turn.maxTokens) });
    if (!r.ok) return { ok: false, message: r.message };
    held.push(r.ledgerId);
    return { ok: true };
  };

  let result: ModelResult;
  try {
    result = await callModel(req, { ...deps, reserveTurn });
  } catch (e) {
    for (const id of held) await release(deps.db, id);
    throw e;
  }

  // Settle the real total on the first reservation; release the rest (AI-21 reconcile).
  if (result.costUsd > 0) await settle(deps.db, held[0], result.costUsd, { runId: deps.runId ?? null });
  else await release(deps.db, held[0]);
  for (const id of held.slice(1)) await release(deps.db, id);

  if (result.errorCode === "spend_limit") {
    await markSpendPaused(deps.db, deps.ws, { nowMs: deps.nowMs(), zone: deps.zone });
  } else if (result.outcome === "ok") {
    await clearSpendPaused(deps.db, deps.ws);
  }
  return result;
}
