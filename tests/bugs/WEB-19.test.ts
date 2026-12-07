// WEB-19: Anthropic's server-side web tools are configured safely (D158). "Prefer our own
// fetcher" is void under D118 ($0, no server); the proof is this config test of the tool block.
import { describe, expect, it } from "vitest";
import { webFetchTool, webSearchTool, FETCH_MAX_CONTENT_TOKENS } from "@/lib/research/tools";

const dateOf = (type: unknown) => Number(String(type).match(/_(\d{8})$/)?.[1] ?? 0);

describe("WEB-19 web tool configuration", () => {
  it("web fetch: one URL, user input only, no cache, direct callers, LinkedIn blocked, content capped", () => {
    const t = webFetchTool();
    expect(t.name).toBe("web_fetch");
    expect(String(t.type)).toMatch(/^web_fetch_\d{8}$/);
    expect(dateOf(t.type)).toBeGreaterThanOrEqual(20260309); // use_cache needs web_fetch_20260309+
    expect(t.allowed_callers).toEqual(["direct"]); // dynamic filtering off: no hidden code execution tool
    expect(t.max_uses).toBe(1);
    expect(t.url_sources).toEqual({ user_input: { type: "all" }, client_tool_results: { type: "none" }, server_tool_results: { type: "none" } });
    expect(t.use_cache).toBe(false);
    expect(t.max_content_tokens).toBe(FETCH_MAX_CONTENT_TOKENS);
    expect([...(t.blocked_domains as string[])].sort()).toEqual(["linkedin.com", "lnkd.in"]);
    expect(t).not.toHaveProperty("allowed_domains"); // the API rejects both together
  });

  it("web search: direct callers, LinkedIn blocked, max_uses set, no allowed_domains", () => {
    const t = webSearchTool({ maxUses: 4 });
    expect(t.name).toBe("web_search");
    expect(String(t.type)).toMatch(/^web_search_\d{8}$/);
    expect(t.allowed_callers).toEqual(["direct"]);
    expect(t.max_uses).toBe(4);
    expect([...(t.blocked_domains as string[])].sort()).toEqual(["linkedin.com", "lnkd.in"]);
    expect(t).not.toHaveProperty("allowed_domains");
  });

  it("neither definition can carry a code execution tool", () => {
    expect(JSON.stringify([webFetchTool(), webSearchTool({ maxUses: 1 })])).not.toContain("code_execution");
  });
});
