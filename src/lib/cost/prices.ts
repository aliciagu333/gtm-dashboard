/**
 * The versioned price table (BP-03d, bugs AI-23/AI-24, WEB-35). Read from the Anthropic pricing
 * page (platform.claude.com/docs/en/about-claude/pricing) on PRICE_TABLE_VERSION. Every ledger
 * row records the version it was priced with, so a later price change never rewrites history.
 *
 * Cost comes only from the response usage fields, each priced on its own:
 *   input_tokens, cache writes (5-minute and 1-hour, from usage.cache_creation when present),
 *   cache reads, output_tokens and server_tool_use.web_search_requests.
 * Rules (as stated on the pricing page):
 *   - Haiku 5.5 prompts over 100,000 tokens pay the high tier on the WHOLE request; the prompt
 *     length counts input + cache reads + cache writes.
 *   - The Batch API is 50% off every token category (it stacks with caching), never web search.
 *   - inference_geo "us" is 1.1x on every token category (not web search).
 *   - Web search is $10 per 1,000 searches; web fetch has no extra charge.
 * An unknown model is priced at the most expensive model in the table, never at $0.
 */
import type { Usage } from "../ai/types";

export const PRICE_TABLE_VERSION = "2026-12-06";

/** US dollars per million tokens. */
export interface TokenPrices {
  input: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
  output: number;
}

export interface ModelPrice extends TokenPrices {
  /** Higher prices for the whole request when the prompt is over `overTokens` (Haiku 5.5). */
  longContext?: TokenPrices & { overTokens: number };
}

export interface PriceTable {
  version: string;
  webSearchPerSearch: number;
  batchMultiplier: number;
  geoUsMultiplier: number;
  models: Record<string, ModelPrice>;
}

export const PRICE_TABLE: PriceTable = {
  version: PRICE_TABLE_VERSION,
  webSearchPerSearch: 10 / 1000,
  batchMultiplier: 0.5,
  geoUsMultiplier: 1.1,
  models: {
    "claude-haiku-5-5": {
      input: 0.1,
      cacheWrite5m: 0.125,
      cacheWrite1h: 0.2,
      cacheRead: 0.01,
      output: 0.5,
      longContext: { overTokens: 100_000, input: 0.5, cacheWrite5m: 0.625, cacheWrite1h: 1, cacheRead: 0.05, output: 2.5 },
    },
    "claude-sonnet-5-5": { input: 2, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1, output: 10 },
    "claude-opus-5-5": { input: 4, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2, output: 20 },
  },
};

export interface CostOptions {
  batch?: boolean;
  geo?: "us" | "global";
  table?: PriceTable;
}

export interface CostBreakdown {
  usd: number;
  tier: "standard" | "long";
  priceVersion: string;
  parts: { input: number; cacheWrite: number; cacheRead: number; output: number; webSearch: number };
}

const num = (v: unknown): number => {
  const n = Number(v ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** The most expensive model in the table: the safe price for a model we don't know. */
export function priciestModel(table: PriceTable = PRICE_TABLE): ModelPrice {
  let best: ModelPrice | null = null;
  for (const m of Object.values(table.models)) {
    if (!best || m.input + m.output > best.input + best.output) best = m;
  }
  if (!best) throw new Error("empty price table");
  return best;
}

export function priceFor(model: string, table: PriceTable = PRICE_TABLE): ModelPrice {
  return table.models[model] ?? priciestModel(table);
}

/** The token prices that apply to a request with this many prompt tokens. */
export function tierPrices(price: ModelPrice, promptTokens: number): { prices: TokenPrices; tier: "standard" | "long" } {
  if (price.longContext && promptTokens > price.longContext.overTokens) {
    return { prices: price.longContext, tier: "long" };
  }
  return { prices: price, tier: "standard" };
}

/** Split the cache-write tokens into 5-minute and 1-hour writes (default: all 5-minute). */
function cacheWrites(usage: Usage): { w5m: number; w1h: number } {
  const total = num(usage.cache_creation_input_tokens);
  const detail = usage.cache_creation as { ephemeral_5m_input_tokens?: unknown; ephemeral_1h_input_tokens?: unknown } | undefined;
  if (detail && typeof detail === "object") {
    const w1h = num(detail.ephemeral_1h_input_tokens);
    const w5m = num(detail.ephemeral_5m_input_tokens);
    // Any write tokens the detail does not account for are priced as 5-minute writes.
    return { w5m: Math.max(w5m, total - w1h), w1h };
  }
  return { w5m: total, w1h: 0 };
}

/** Dollar cost of one response from its usage fields (AI-23, AI-24). */
export function costFromUsage(model: string, usage: Usage, opts: CostOptions = {}): CostBreakdown {
  const table = opts.table ?? PRICE_TABLE;
  const price = priceFor(model, table);
  const input = num(usage.input_tokens);
  const output = num(usage.output_tokens);
  const read = num(usage.cache_read_input_tokens);
  const { w5m, w1h } = cacheWrites(usage);
  const { prices, tier } = tierPrices(price, input + read + w5m + w1h);

  const geo = opts.geo ?? (usage.inference_geo === "us" ? "us" : "global");
  let mult = 1;
  if (opts.batch) mult *= table.batchMultiplier;
  if (geo === "us") mult *= table.geoUsMultiplier;

  const perTok = (n: number, p: number) => (n * p * mult) / 1_000_000;
  const tool = usage.server_tool_use as { web_search_requests?: unknown } | undefined;
  const parts = {
    input: perTok(input, prices.input),
    cacheWrite: perTok(w5m, prices.cacheWrite5m) + perTok(w1h, prices.cacheWrite1h),
    cacheRead: perTok(read, prices.cacheRead),
    output: perTok(output, prices.output),
    webSearch: num(tool?.web_search_requests) * table.webSearchPerSearch,
  };
  const usd = parts.input + parts.cacheWrite + parts.cacheRead + parts.output + parts.webSearch;
  return { usd, tier, priceVersion: table.version, parts };
}
