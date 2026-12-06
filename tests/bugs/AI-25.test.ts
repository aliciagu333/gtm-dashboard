// AI-25: pre-call estimates never undercount. They use the token-counting endpoint for the
// target model plus a 15% margin, and fall back to a conservative chars/3 bound (+15%) only when
// counting is unavailable. The fixture holds measured (chars, tokens) pairs for the current
// tokenizer (tests/fixtures/token-counts.json, D300): the bound must be >= actual in >= 95%.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { charBoundTokens, countInputTokens, SAFETY_MARGIN, COUNT_TOKENS_URL } from "@/lib/cost/estimate";
import type { Transport } from "@/lib/ai/client";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(readFileSync(path.join(here, "..", "fixtures", "token-counts.json"), "utf8")) as {
  samples: Array<{ name: string; chars: number; tokens: number }>;
};

describe("AI-25 token estimates are conservative", () => {
  it("SAFETY_MARGIN is 15%", () => {
    expect(SAFETY_MARGIN).toBe(1.15);
  });

  it("a 50k-char page: the fallback bound is >= 50,000/3", () => {
    expect(charBoundTokens(50_000)).toBeGreaterThanOrEqual(Math.ceil((50_000 / 3) * 1.15));
  });

  it("the fallback bound is >= the recorded actual in at least 95% of fixtures", () => {
    expect(fixtures.samples.length).toBeGreaterThanOrEqual(20);
    const ok = fixtures.samples.filter((s) => charBoundTokens(s.chars) >= s.tokens).length;
    expect(ok / fixtures.samples.length).toBeGreaterThanOrEqual(0.95);
  });

  it("uses the count_tokens endpoint for the target model and adds the margin", async () => {
    const seen: Array<{ url: string; model: unknown }> = [];
    const transport: Transport = async (req) => {
      seen.push({ url: req.url, model: req.body.model });
      return { status: 200, headers: {}, body: { input_tokens: 1000 } };
    };
    const r = await countInputTokens({ model: "claude-sonnet-5-5", messages: [{ role: "user", content: "x".repeat(10) }] }, { transport });
    expect(seen).toEqual([{ url: COUNT_TOKENS_URL, model: "claude-sonnet-5-5" }]);
    expect(r.source).toBe("count_tokens");
    expect(r.tokens).toBe(1150);
  });

  it("falls back to the char bound when counting fails, never to a smaller guess", async () => {
    const transport: Transport = async () => ({ status: 429, headers: {}, body: { type: "error" } });
    const messages = [{ role: "user", content: "y".repeat(30_000) }];
    const r = await countInputTokens({ model: "claude-sonnet-5-5", messages }, { transport });
    expect(r.source).toBe("char_bound");
    expect(r.tokens).toBeGreaterThanOrEqual(Math.ceil((30_000 / 3) * 1.15));
  });
});
