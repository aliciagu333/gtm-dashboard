// AI-23: the cost meter counts every usage field, each priced separately: input, cache writes
// (5-minute 1.25x, 1-hour 2x), cache reads (Sonnet/Opus 5.5 at 0.05x) and output. Expected
// values are hand-computed from the Anthropic pricing page read 2026-12-06 (D300), never from
// running the code.
import { describe, expect, it } from "vitest";
import { costFromUsage } from "@/lib/cost/prices";
import { costUsd } from "@/lib/ai/registry";

describe("AI-23 cost includes cache reads and writes", () => {
  it("Sonnet 5.5 {in:100, cw:1000, cr:5000, out:200} = $0.0052", () => {
    // 100 x $2 + 1000 x $2.50 (5-min write) + 5000 x $0.10 (read) + 200 x $10, per million
    // = 200 + 2500 + 500 + 2000 = 5200 micro-dollars.
    const c = costFromUsage("claude-sonnet-5-5", {
      input_tokens: 100,
      cache_creation_input_tokens: 1000,
      cache_read_input_tokens: 5000,
      output_tokens: 200,
    });
    expect(c.usd).toBeCloseTo(0.0052, 10);
  });

  it("1-hour cache writes are priced at 2x, 5-minute writes at 1.25x", () => {
    // 400 x $2.50 + 600 x $4.00 = 1000 + 2400 = 3400 micro-dollars.
    const c = costFromUsage("claude-sonnet-5-5", {
      input_tokens: 0,
      output_tokens: 0,
      cache_creation_input_tokens: 1000,
      cache_creation: { ephemeral_5m_input_tokens: 400, ephemeral_1h_input_tokens: 600 },
    });
    expect(c.usd).toBeCloseTo(0.0034, 10);
  });

  it("Opus 5.5 cache reads are 0.05x input ($0.20 per million)", () => {
    const c = costFromUsage("claude-opus-5-5", { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1_000_000 });
    expect(c.usd).toBeCloseTo(0.2, 10);
  });

  it("the model client's costUsd uses the same table (no input-only shortcut)", () => {
    const usage = { input_tokens: 100, cache_creation_input_tokens: 1000, cache_read_input_tokens: 5000, output_tokens: 200 };
    expect(costUsd("claude-sonnet-5-5", usage)).toBeCloseTo(0.0052, 10);
  });
});
