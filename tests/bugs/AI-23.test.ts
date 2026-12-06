// AI-23: cost must come from ALL usage fields, not input_tokens only. Cache reads and cache
// writes are priced separately (write 1.25x for the 5-minute TTL, read a 0.1x multiplier), so
// a cache-heavy call is not under-reported. Expected values are hand-computed from the price
// table in docs/spec/BUG_PREVENTION.md (AI-23), never from the implementation.
import { describe, expect, it } from "vitest";
import { priceCostUsd } from "@/lib/ai/pricing";
import type { Usage } from "@/lib/ai/types";

describe("AI-23 cost includes cache read + cache write, each priced separately", () => {
  it("Sonnet 5.5 {in:100, cw:1000, cr:5000} (5-minute cache) equals the hand-computed cost", () => {
    // Sonnet input rate = $2 / MTok.
    //   input  = 100   / 1e6 * 2            = 0.0002
    //   write  = 1000  / 1e6 * 2 * 1.25     = 0.0025   (5-minute TTL write = 1.25x)
    //   read   = 5000  / 1e6 * 2 * 0.1      = 0.0010   (cache read = 0.1x)
    //   total                               = 0.0037
    const usage: Usage = {
      input_tokens: 100,
      output_tokens: 0,
      cache_creation_input_tokens: 1000,
      cache_read_input_tokens: 5000,
    };
    expect(priceCostUsd("claude-sonnet-5-5", usage)).toBeCloseTo(0.0037, 8);
  });

  it("a call that reports only input_tokens is NOT undercounted when cache fields exist", () => {
    // Proves the meter does not read input_tokens alone: the cache fields raise the cost.
    const inputOnly: Usage = { input_tokens: 100, output_tokens: 0 };
    const withCache: Usage = {
      input_tokens: 100,
      output_tokens: 0,
      cache_creation_input_tokens: 1000,
      cache_read_input_tokens: 5000,
    };
    expect(priceCostUsd("claude-sonnet-5-5", withCache)).toBeGreaterThan(priceCostUsd("claude-sonnet-5-5", inputOnly));
  });
});
