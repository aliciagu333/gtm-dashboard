// AI-26: a stable prompt prefix (tools -> system -> static rubric) with the cache breakpoint
// on the last stable block; variable data goes after it, so the cache can actually hit.
import { describe, expect, it } from "vitest";
import { callModel, buildCachedPrefix, type Transport } from "@/lib/ai/client";
import { deps, okBody } from "../support/ai";

describe("AI-26 prompt caching uses a stable prefix", () => {
  it("builds a byte-identical prefix for identical stable inputs, breakpoint on the last stable block", () => {
    const a = buildCachedPrefix({ tools: [{ name: "t", description: "d", input_schema: { type: "object" } }], system: "sys", rubric: "rubric" });
    const b = buildCachedPrefix({ tools: [{ name: "t", description: "d", input_schema: { type: "object" } }], system: "sys", rubric: "rubric" });
    expect(JSON.stringify(a)).toEqual(JSON.stringify(b));
    const sys = a.system as Array<Record<string, unknown>>;
    expect(sys[sys.length - 1].cache_control).toEqual({ type: "ephemeral" });
  });

  it("surfaces cache_read_input_tokens from the second call with the same prefix", async () => {
    let n = 0;
    const transport: Transport = async () => {
      n++;
      const usage = n === 1 ? { input_tokens: 1000, output_tokens: 5, cache_creation_input_tokens: 1000, cache_read_input_tokens: 0 } : { input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 1000 };
      return { status: 200, headers: {}, body: okBody("end_turn", [{ type: "text", text: "ok" }], usage) };
    };
    const req = { tier: "small" as const, messages: [], maxTokens: 128, system: "sys", rubric: "rubric" };
    await callModel(req, deps(transport));
    const second = await callModel(req, deps(transport));
    expect(second.usage.cache_read_input_tokens).toBeGreaterThan(0);
  });
});
