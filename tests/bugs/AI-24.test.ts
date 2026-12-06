// AI-24: price tiers and multipliers, table-driven. Haiku 5.5 above 100K prompt tokens pays the
// high tier on the WHOLE request (cache reads/writes count toward the threshold); batch is -50%
// on every token category; web search is $10 per 1,000; inference_geo "us" is 1.1x on tokens.
// Hand-computed from the pricing page read 2026-12-06 (D167).
import { describe, expect, it } from "vitest";
import { costFromUsage, PRICE_TABLE_VERSION } from "@/lib/cost/prices";

const cases: Array<{ name: string; model: string; usage: Record<string, unknown>; opts?: { batch?: boolean; geo?: "us" | "global" }; usd: number; tier?: string }> = [
  // 90,000 x $0.10 + 1,000 x $0.50 = 9,000 + 500
  { name: "Haiku 90K prompt stays standard", model: "claude-haiku-5-5", usage: { input_tokens: 90_000, output_tokens: 1_000 }, usd: 0.0095, tier: "standard" },
  // 120,000 x $0.50 + 1,000 x $2.50 = 60,000 + 2,500
  { name: "Haiku 120K prompt pays the high tier on everything", model: "claude-haiku-5-5", usage: { input_tokens: 120_000, output_tokens: 1_000 }, usd: 0.0625, tier: "long" },
  // 60,000 in + 50,000 cache read = 110,000 > 100,000: 60,000 x $0.50 + 50,000 x $0.05
  { name: "Haiku cache reads count toward the 100K threshold", model: "claude-haiku-5-5", usage: { input_tokens: 60_000, cache_read_input_tokens: 50_000, output_tokens: 0 }, usd: 0.0325, tier: "long" },
  // exactly 100,000 is NOT over the threshold: 100,000 x $0.10
  { name: "Haiku exactly 100K is standard", model: "claude-haiku-5-5", usage: { input_tokens: 100_000, output_tokens: 0 }, usd: 0.01, tier: "standard" },
  // Sonnet has no long tier: 300,000 x $2
  { name: "Sonnet 300K has no long tier", model: "claude-sonnet-5-5", usage: { input_tokens: 300_000, output_tokens: 0 }, usd: 0.6, tier: "standard" },
  // batch: (1,000 x $2 + 1,000 x $10) x 0.5
  { name: "batch halves token cost", model: "claude-sonnet-5-5", usage: { input_tokens: 1_000, output_tokens: 1_000 }, opts: { batch: true }, usd: 0.006 },
  // batch stacks with cache: 10,000 cache read x $0.10 x 0.5
  { name: "batch stacks with cache reads", model: "claude-sonnet-5-5", usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 10_000 }, opts: { batch: true }, usd: 0.0005 },
  // web search: 3 x $0.01, plus 20 x $2 + 15 x $10 tokens
  { name: "web search $10 per 1,000", model: "claude-sonnet-5-5", usage: { input_tokens: 20, output_tokens: 15, server_tool_use: { web_search_requests: 3 } }, usd: 0.03 + 0.00019 },
  // batch does not discount web search: 2 x $0.01 + 0
  { name: "batch never discounts web search", model: "claude-sonnet-5-5", usage: { input_tokens: 0, output_tokens: 0, server_tool_use: { web_search_requests: 2 } }, opts: { batch: true }, usd: 0.02 },
  // geo us: (1,000 x $4 + 1,000 x $20) x 1.1
  { name: "inference_geo us is 1.1x on tokens", model: "claude-opus-5-5", usage: { input_tokens: 1_000, output_tokens: 1_000 }, opts: { geo: "us" }, usd: 0.0264 },
  // geo us on Haiku long tier: (120,000 x $0.50) x 1.1
  { name: "geo us stacks on the Haiku high tier", model: "claude-haiku-5-5", usage: { input_tokens: 120_000, output_tokens: 0 }, opts: { geo: "us" }, usd: 0.066, tier: "long" },
  // geo us reported in the usage object itself
  { name: "geo from usage.inference_geo", model: "claude-opus-5-5", usage: { input_tokens: 1_000, output_tokens: 1_000, inference_geo: "us" }, usd: 0.0264 },
];

describe("AI-24 versioned price table with tier rules", () => {
  for (const c of cases) {
    it(c.name, () => {
      const r = costFromUsage(c.model, c.usage as never, c.opts);
      expect(r.usd).toBeCloseTo(c.usd, 10);
      if (c.tier) expect(r.tier).toBe(c.tier);
      expect(r.priceVersion).toBe(PRICE_TABLE_VERSION);
    });
  }

  it("an unknown model is priced at the most expensive model, never $0", () => {
    const r = costFromUsage("claude-unknown-9", { input_tokens: 1_000_000, output_tokens: 0 });
    expect(r.usd).toBeGreaterThanOrEqual(4);
  });

  it("the table carries a dated version", () => {
    expect(PRICE_TABLE_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
