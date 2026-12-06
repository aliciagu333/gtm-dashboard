// AI-24: the price table carries tier rules and multipliers. Table-driven tests, one per rule,
// with values hand-computed from docs/spec/BUG_PREVENTION.md (AI-24): Haiku 5.5 above 100K is a
// high tier (5x on the whole request), batch is -50%, web search is $10 per 1,000, and
// inference_geo "us" is 1.1x. Never computed from the implementation.
import { describe, expect, it } from "vitest";
import { priceCostUsd, WEB_SEARCH_PER_THOUSAND, BATCH_MULTIPLIER, GEO_US_MULTIPLIER } from "@/lib/ai/pricing";
import type { Usage } from "@/lib/ai/types";

const u = (o: Partial<Usage>): Usage => ({ input_tokens: 0, output_tokens: 0, ...o });

describe("AI-24 price tiers and multipliers", () => {
  it("Haiku 5.5 above 100K input tokens applies the high tier (5x on the request)", () => {
    // Haiku input rate = $0.10 / MTok.
    //   120K below tier would be 120000/1e6*0.1 = 0.012; high tier x5 = 0.06.
    expect(priceCostUsd("claude-haiku-5-5", u({ input_tokens: 120_000 }))).toBeCloseTo(0.06, 8);
    //   50K stays in the base tier: 50000/1e6*0.1 = 0.005.
    expect(priceCostUsd("claude-haiku-5-5", u({ input_tokens: 50_000 }))).toBeCloseTo(0.005, 8);
  });

  it("batch pricing is -50%", () => {
    expect(BATCH_MULTIPLIER).toBe(0.5);
    // Sonnet {in:1000}: base 1000/1e6*2 = 0.002; batch = 0.001.
    expect(priceCostUsd("claude-sonnet-5-5", u({ input_tokens: 1000 }), { batch: true })).toBeCloseTo(0.001, 8);
    expect(priceCostUsd("claude-sonnet-5-5", u({ input_tokens: 1000 }), { batch: false })).toBeCloseTo(0.002, 8);
  });

  it("web search is $10 per 1,000 requests", () => {
    expect(WEB_SEARCH_PER_THOUSAND).toBe(10);
    expect(priceCostUsd("claude-sonnet-5-5", u({ server_tool_use: { web_search_requests: 1000 } }))).toBeCloseTo(10, 6);
    expect(priceCostUsd("claude-sonnet-5-5", u({ server_tool_use: { web_search_requests: 1 } }))).toBeCloseTo(0.01, 8);
  });

  it("inference_geo 'us' is 1.1x on the token cost", () => {
    expect(GEO_US_MULTIPLIER).toBe(1.1);
    // Sonnet {in:1000}: 0.002 * 1.1 = 0.0022.
    expect(priceCostUsd("claude-sonnet-5-5", u({ input_tokens: 1000 }), { geo: "us" })).toBeCloseTo(0.0022, 8);
  });
});
