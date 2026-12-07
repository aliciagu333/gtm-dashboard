/**
 * Cost estimates before money is spent (BP-03d, GC-G3, bugs AI-25/AI-22). A reservation and a
 * bulk-run estimate are both worst cases, so the founder's cap can never be overshot by an
 * undercount:
 *   - input tokens come from Anthropic's count_tokens endpoint for the target model plus a 15%
 *     margin; only when counting is unavailable do we use a conservative chars/3 bound (+15%),
 *     never a smaller guess (4.7+ tokenizers produce about 30% more tokens);
 *   - input is priced at the dearest input rate (a 1-hour cache write), output at max_tokens,
 *     and every allowed web search is counted.
 * The first bulk run is capped at 10 accounts so the founder sees results before spending more.
 */
import type { Transport } from "../ai/client";
import { CORS_HEADER } from "../ai/client";
import { modelForTier } from "../ai/registry";
import type { Tier } from "../ai/types";
import { PRICE_TABLE, priceFor, tierPrices, type PriceTable } from "./prices";

export const SAFETY_MARGIN = 1.15;
export const CHARS_PER_TOKEN_FLOOR = 3;
export const COUNT_TOKENS_URL = "https://api.anthropic.com/v1/messages/count_tokens";
export const FIRST_RUN_LIMIT = 10;

/** Conservative token bound for text we could not count: ceil(chars / 3 x 1.15). */
export function charBoundTokens(chars: number): number {
  return Math.ceil((Math.max(0, chars) / CHARS_PER_TOKEN_FLOOR) * SAFETY_MARGIN);
}

export interface CountRequest {
  model: string;
  system?: unknown;
  messages: unknown[];
  tools?: unknown[];
}

/** Characters of everything the model reads (system, messages, tools) as sent. */
export function requestChars(req: Omit<CountRequest, "model">): number {
  return JSON.stringify({ system: req.system ?? null, messages: req.messages, tools: req.tools ?? [] }).length;
}

/**
 * Input tokens for a request: count_tokens (+15%) when a transport is given and answers, else
 * the conservative char bound. A failure never yields a smaller number than the bound.
 */
export async function countInputTokens(
  req: CountRequest,
  deps: { transport?: Transport } = {},
): Promise<{ tokens: number; source: "count_tokens" | "char_bound" }> {
  const bound = charBoundTokens(requestChars(req));
  if (deps.transport) {
    try {
      const body: Record<string, unknown> = { model: req.model, messages: req.messages };
      if (req.system !== undefined) body.system = req.system;
      if (req.tools?.length) body.tools = req.tools;
      const resp = await deps.transport({
        url: COUNT_TOKENS_URL,
        headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", [CORS_HEADER]: "true" },
        body,
      });
      const n = (resp.body as { input_tokens?: unknown } | null)?.input_tokens;
      if (resp.status === 200 && typeof n === "number" && Number.isFinite(n) && n >= 0) {
        return { tokens: Math.ceil(n * SAFETY_MARGIN), source: "count_tokens" };
      }
    } catch {
      // fall through to the conservative bound
    }
  }
  return { tokens: bound, source: "char_bound" };
}

export interface CallPlan {
  model: string;
  inputTokens: number;
  maxTokens: number;
  webSearches?: number;
  batch?: boolean;
}

/** The most one call can cost: dearest input rate, full max_tokens, every web search. */
export function worstCaseCallUsd(plan: CallPlan, table: PriceTable = PRICE_TABLE): number {
  const { prices } = tierPrices(priceFor(plan.model, table), plan.inputTokens);
  const inputRate = Math.max(prices.input, prices.cacheWrite5m, prices.cacheWrite1h, prices.cacheRead);
  const mult = plan.batch ? table.batchMultiplier : 1;
  // inference_geo "us" is never sent by this app; if it ever is, the 1.1x applies here too.
  const tokens = ((plan.inputTokens * inputRate + plan.maxTokens * prices.output) * mult) / 1_000_000;
  return tokens + Math.max(0, plan.webSearches ?? 0) * table.webSearchPerSearch;
}

export interface AccountCall {
  tier: Tier;
  inputTokens: number;
  maxTokens: number;
  webSearches?: number;
  count?: number;
}

/**
 * Our estimate (L) of one account's research: four quarantined extractions on Small, one
 * researcher call with up to 5 web searches on Mid, one writer call on Mid. BP-05a replaces it
 * with the real research plan; the estimate stays a worst case.
 */
export const DEFAULT_ACCOUNT_PLAN: AccountCall[] = [
  { tier: "small", inputTokens: 20_000, maxTokens: 1_000, count: 4 },
  { tier: "mid", inputTokens: 30_000, maxTokens: 4_000, webSearches: 5 },
  { tier: "mid", inputTokens: 10_000, maxTokens: 2_000 },
];

export function perAccountUsd(plan: AccountCall[] = DEFAULT_ACCOUNT_PLAN, opts: { batch?: boolean } = {}): number {
  let usd = 0;
  for (const c of plan) {
    const model = modelForTier(c.tier).id;
    usd += (c.count ?? 1) * worstCaseCallUsd({ model, inputTokens: c.inputTokens, maxTokens: c.maxTokens, webSearches: c.webSearches, batch: opts.batch });
  }
  return usd;
}

export interface BulkEstimate {
  requested: number;
  accepted: number;
  perAccountUsd: number;
  usd: number;
  cappedReason: string | null;
}

export const FIRST_RUN_REASON = `Your first bulk run is limited to ${FIRST_RUN_LIMIT} accounts, so you can check the results before spending more.`;

/** The estimate shown before every bulk action; the first run is capped at 10 accounts. */
export function estimateBulkRun(args: { accounts: number; firstRun: boolean; plan?: AccountCall[]; batch?: boolean }): BulkEstimate {
  const requested = Math.max(0, Math.floor(args.accounts));
  const capped = args.firstRun && requested > FIRST_RUN_LIMIT;
  const accepted = capped ? FIRST_RUN_LIMIT : requested;
  const each = perAccountUsd(args.plan, { batch: args.batch });
  return { requested, accepted, perAccountUsd: each, usd: each * accepted, cappedReason: capped ? FIRST_RUN_REASON : null };
}
