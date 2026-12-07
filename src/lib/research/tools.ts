/**
 * Anthropic web tool definitions (D158, AGENTS §00, WEB-19). Each research call holds exactly
 * one of these and nothing else (AI-73):
 *  - web fetch `web_fetch_20260309`: the first version with `use_cache` (WEB-19, WEB-32);
 *    `allowed_callers: ["direct"]` turns dynamic filtering off, so no code execution tool is
 *    added behind our back; one URL per call, only from the user message (`url_sources`).
 *  - web search `web_search_20250305`: the basic version, which never adds code execution;
 *    `allowed_callers: ["direct"]` is set as well, as D158 asks.
 * Both block LinkedIn with `blocked_domains` and never send `allowed_domains` (the API refuses
 * the two together).
 */
import { BLOCKED_DOMAINS } from "./denylist";

export const WEB_FETCH_TOOL_TYPE = "web_fetch_20260309";
export const WEB_SEARCH_TOOL_TYPE = "web_search_20250305";

/** Cap on the fetched page's text tokens (WEB-21): about 80 KB of text, far below a 100K prompt. */
export const FETCH_MAX_CONTENT_TOKENS = 20_000;

/** The default and the ceiling for web searches in one call. */
export const DEFAULT_SEARCH_MAX_USES = 3;
export const SEARCH_MAX_USES_CEILING = 10;

export function webFetchTool(): Record<string, unknown> {
  return {
    type: WEB_FETCH_TOOL_TYPE,
    name: "web_fetch",
    allowed_callers: ["direct"],
    max_uses: 1,
    url_sources: {
      user_input: { type: "all" },
      client_tool_results: { type: "none" },
      server_tool_results: { type: "none" },
    },
    use_cache: false,
    max_content_tokens: FETCH_MAX_CONTENT_TOKENS,
    blocked_domains: [...BLOCKED_DOMAINS],
  };
}

export function webSearchTool(opts: { maxUses: number }): Record<string, unknown> {
  const maxUses = Math.max(1, Math.min(SEARCH_MAX_USES_CEILING, Math.floor(opts.maxUses)));
  return {
    type: WEB_SEARCH_TOOL_TYPE,
    name: "web_search",
    allowed_callers: ["direct"],
    max_uses: maxUses,
    blocked_domains: [...BLOCKED_DOMAINS],
  };
}
