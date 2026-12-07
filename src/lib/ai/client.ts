/**
 * The one model client (AGENTS §1). Every agent calls Claude through callModel — never fetch
 * directly — so one place owns: the browser-direct CORS header, the retired-model guard, the
 * ban on send tools (AI-30), one retry layer (AI-19/20/71), the pacer (AI-18/71), prompt
 * caching (AI-26), pause_turn continuation (AI-05) and the plain-outcome mapping of every
 * non-success stop reason (AI-01/03/04/06). The caller only ever sees a ModelResult.
 */
import type { ModelResult, Outcome, StopDetails, Usage } from "./types";
import { emptyUsage } from "./types";
import { Pacer } from "./pacer";
import { classifyError, type ClassifiedError } from "./errors";
import { withRetry, type AttemptResult } from "./retry";
import { MODEL_REGISTRY, modelForTier, checkRegistry, costUsd, type ModelSpec } from "./registry";

export const CORS_HEADER = "anthropic-dangerous-direct-browser-access";
export const PAUSE_TURN_LIMIT = 5;
const API_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

export type Transport = (req: {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}) => Promise<{ status: number | null; headers: Record<string, string>; body: unknown }>;

export interface CallModelDeps {
  transport: Transport;
  nowMs: () => number;
  sleep: (ms: number) => Promise<void>;
  pacer?: Pacer;
  registry?: ModelSpec[];
  maxAttempts?: number;
  firstCallTimeoutMs?: number;
  defaultTimeoutMs?: number;
  seenSchemas?: Set<string>;
  maxTokensCap?: number;
  random?: () => number;
  /**
   * BP-03d (AI-21): called before every extra billed turn inside one callModel (a pause_turn
   * continuation or the one max_tokens retry) so the cost cap is checked before EACH call, not
   * only the first. Returning ok:false stops with a plain "cost_cap" outcome and no HTTP call.
   */
  reserveTurn?: (turn: { reason: "pause_turn" | "token_retry"; maxTokens: number }) => Promise<{ ok: boolean; message?: string }>;
}

export interface ToolSpec {
  name: string;
  [k: string]: unknown;
}

export interface CallModelRequest {
  tier: "small" | "mid" | "large";
  system?: string;
  messages: unknown[];
  tools?: ToolSpec[];
  maxTokens: number;
  schemaName?: string;
  rubric?: string;
  containerId?: string;
}

/** Thrown (and caught by callModel) when a request carries a send/calendar/LinkedIn tool. */
export class SendToolError extends Error {
  constructor(readonly toolName: string) {
    super(`No agent may hold a send tool; refused "${toolName}" (AI-30).`);
    this.name = "SendToolError";
  }
}

const SEND_TOOL_RE = /send|calendar|linkedin|invite|schedule/i;

/** Refuse any tool that could drive an outgoing message or calendar action (AI-30). */
export function assertNoSendTool(tools: Array<{ name: string }> | undefined): void {
  for (const t of tools ?? []) {
    if (SEND_TOOL_RE.test(t.name)) throw new SendToolError(t.name);
  }
}

interface TextBlock {
  type: string;
  text: string;
}

/** Select the text block by type — never assume content[0] is text (AI-07). */
export function selectTextBlock(blocks: unknown[]): TextBlock | null {
  for (const b of blocks) {
    if (b && typeof b === "object" && (b as { type?: string }).type === "text") {
      return b as TextBlock;
    }
  }
  return null;
}

export interface CachedPrefix {
  system: Array<Record<string, unknown>>;
  tools: ToolSpec[];
}

/**
 * Build a stable, cacheable prefix: tools then system then the static rubric, with the cache
 * breakpoint on the last stable block so variable data placed after it never busts the cache
 * (AI-26). Byte-identical inputs produce a byte-identical prefix.
 */
export function buildCachedPrefix(input: { tools?: ToolSpec[]; system?: string; rubric?: string }): CachedPrefix {
  const blocks: Array<Record<string, unknown>> = [];
  if (input.system) blocks.push({ type: "text", text: input.system });
  if (input.rubric) blocks.push({ type: "text", text: input.rubric });
  if (blocks.length) blocks[blocks.length - 1].cache_control = { type: "ephemeral" };
  return { system: blocks, tools: input.tools ?? [] };
}

function normUsage(u: unknown): Usage {
  if (!u || typeof u !== "object") return emptyUsage();
  const o = u as Record<string, unknown>;
  return {
    ...o,
    input_tokens: Number(o.input_tokens ?? 0),
    output_tokens: Number(o.output_tokens ?? 0),
  } as Usage;
}

function baseResult(model: string): ModelResult {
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
    errorCode: null,
    message: null,
    tokenRetries: 0,
    toolUseDropped: false,
  };
}

interface AnthropicMessage {
  id?: string;
  model?: string;
  content?: unknown[];
  stop_reason?: string;
  stop_details?: { type: string; category?: string | null; explanation?: string } | null;
  usage?: unknown;
  container?: { id?: string } | null;
}

export async function callModel(req: CallModelRequest, deps: CallModelDeps): Promise<ModelResult> {
  const registry = deps.registry ?? MODEL_REGISTRY;
  const spec = modelForTier(req.tier, registry);

  // Guard 1: no agent ever holds a send tool (AI-30). Refuse before any network call.
  try {
    assertNoSendTool(req.tools);
  } catch (e) {
    if (e instanceof SendToolError) {
      return { ...baseResult(spec.id), outcome: "error", errorCode: "send_tool_forbidden", message: e.message };
    }
    throw e;
  }

  // Guard 2: a retired/retiring/alias model must not run (AI-12).
  const problem = checkRegistry(deps.nowMs(), registry).find((p) => p.id === spec.id);
  if (problem) {
    return { ...baseResult(spec.id), outcome: "error", errorCode: "retired_model", message: problem.message };
  }

  const prefix = buildCachedPrefix({ tools: req.tools, system: req.system, rubric: req.rubric });

  // The first call of a new structured-output schema gets a longer timeout once (AI-69).
  let timeoutMs: number | undefined = deps.defaultTimeoutMs;
  if (req.schemaName && deps.seenSchemas) {
    if (!deps.seenSchemas.has(req.schemaName)) {
      timeoutMs = deps.firstCallTimeoutMs ?? deps.defaultTimeoutMs;
      deps.seenSchemas.add(req.schemaName);
    } else {
      timeoutMs = deps.defaultTimeoutMs;
    }
  }

  const headers: Record<string, string> = {
    "content-type": "application/json",
    "anthropic-version": ANTHROPIC_VERSION,
    [CORS_HEADER]: "true",
  };

  let messages = [...req.messages];
  let tokens = req.maxTokens;
  let containerId = req.containerId;
  let pauseCount = 0;
  let tokenRetries = 0;
  // Every billed response adds its own cost: a continuation or retry is a separate charge.
  let totalCost = 0;

  for (;;) {
    const body: Record<string, unknown> = {
      model: spec.id,
      max_tokens: tokens,
      messages,
    };
    if (prefix.system.length) body.system = prefix.system;
    if (prefix.tools.length) body.tools = prefix.tools;
    if (containerId) body.container = { id: containerId };
    if (req.schemaName) body.schema_name = req.schemaName;
    if (timeoutMs !== undefined) body.timeoutMs = timeoutMs;

    const runHttp = () =>
      deps.pacer ? deps.pacer.run(() => deps.transport({ url: API_URL, headers, body })) : deps.transport({ url: API_URL, headers, body });

    const attempt = async (): Promise<AttemptResult<{ status: number | null; headers: Record<string, string>; body: unknown }>> => {
      let resp: { status: number | null; headers: Record<string, string>; body: unknown };
      try {
        resp = await runHttp();
      } catch (e) {
        // A dropped connection / stream error is a retryable network failure (AI-19).
        resp = { status: null, headers: {}, body: { message: String(e) } };
      }
      if (resp.status === 200) return { ok: true, value: resp };
      const cls = classifyError({ status: resp.status, headers: resp.headers, body: resp.body });
      return { ok: false, error: { retryable: cls.retryable, retryAfterMs: cls.retryAfterMs, cls } };
    };

    const outcome = await withRetry(attempt, {
      sleep: deps.sleep,
      nowMs: deps.nowMs,
      maxAttempts: deps.maxAttempts,
      jitter: deps.random,
    });

    if (outcome.gaveUp || !outcome.value) {
      const cls = outcome.lastError?.cls as ClassifiedError | undefined;
      return {
        ...baseResult(spec.id),
        outcome: "error",
        errorCode: cls?.kind ?? "network",
        message: cls?.message ?? "The request failed.",
        attempts: outcome.attempts,
        tokenRetries,
        costUsd: totalCost,
      };
    }

    const resp = outcome.value;
    const parsed = (resp.body ?? {}) as AnthropicMessage;
    const content = Array.isArray(parsed.content) ? parsed.content : [];
    const usage = normUsage(parsed.usage);
    const model = parsed.model ?? spec.id;
    totalCost += costUsd(model, usage, registry);
    const requestId =
      resp.headers?.["request-id"] ?? resp.headers?.["x-request-id"] ?? (typeof parsed.id === "string" ? parsed.id : null);
    const base: ModelResult = {
      ...baseResult(model),
      blocks: content,
      stopReason: parsed.stop_reason ?? null,
      usage,
      model,
      requestId,
      attempts: outcome.attempts,
      costUsd: totalCost,
      tokenRetries,
    };

    const extraTurn = async (reason: "pause_turn" | "token_retry", maxTokens: number): Promise<ModelResult | null> => {
      if (!deps.reserveTurn) return null;
      const ok = await deps.reserveTurn({ reason, maxTokens });
      if (ok.ok) return null;
      return { ...base, outcome: "error", errorCode: "cost_cap", message: ok.message ?? "The daily limit was reached." };
    };

    const stop = parsed.stop_reason;
    const lastIsTool = content.length > 0 && (content[content.length - 1] as { type?: string })?.type === "tool_use";

    if (stop === "pause_turn") {
      if (pauseCount >= PAUSE_TURN_LIMIT) {
        return { ...base, outcome: "error", errorCode: "pause_limit", message: "The model paused too many times." };
      }
      const refused = await extraTurn("pause_turn", tokens);
      if (refused) return refused;
      pauseCount++;
      messages = [...messages, { role: "assistant", content }];
      if (parsed.container?.id) containerId = parsed.container.id;
      continue;
    }

    if (stop === "refusal") {
      const sd = parsed.stop_details;
      const stopDetails: StopDetails = sd
        ? { type: sd.type, category: sd.category ?? null, explanation: sd.explanation }
        : { type: "refusal", category: null };
      return { ...base, outcome: "refused", text: null, stopDetails };
    }

    if (stop === "max_tokens") {
      if (tokenRetries === 0) {
        const cap = deps.maxTokensCap ?? Number.POSITIVE_INFINITY;
        const next = Math.min(tokens * 2, cap);
        const refused = await extraTurn("token_retry", next);
        if (refused) return { ...refused, outcome: "truncated", tokenRetries, toolUseDropped: lastIsTool };
        tokenRetries = 1;
        tokens = next;
        continue;
      }
      return { ...base, outcome: "truncated", tokenRetries, toolUseDropped: lastIsTool };
    }

    if (stop === "model_context_window_exceeded") {
      return { ...base, outcome: "truncated", toolUseDropped: lastIsTool };
    }

    // end_turn / stop_sequence / tool_use
    const textBlock = selectTextBlock(content);
    const blank = !textBlock || textBlock.text.trim() === "";
    if (content.length === 0 || (blank && stop !== "tool_use")) {
      return { ...base, outcome: "empty" as Outcome, errorCode: "empty_response", text: null };
    }
    return { ...base, outcome: "ok", text: textBlock?.text ?? null };
  }
}
