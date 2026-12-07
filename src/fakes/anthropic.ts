/**
 * Fake Anthropic Messages API (browser-direct, BYOK). Reproduces the shapes in
 * tests/contracts/recorded/anthropic.json; the contract test (CC-36) fails if it
 * drifts. Deterministic — no network, no real key.
 */
export interface FakeRequest {
  op?: string;
  model?: string;
  max_tokens?: number;
  scenario?: string;
  [k: string]: unknown;
}

export function handle(request: FakeRequest): unknown {
  const model = request.model ?? "claude-opus-4-8";
  // count_tokens (BP-03d, AI-25): a deterministic count, about 3.2 characters per token.
  if (request.op === "messages.count_tokens") {
    const chars = JSON.stringify({ system: request.system ?? null, messages: request.messages ?? [] }).length;
    return { input_tokens: Math.max(1, Math.ceil(chars / 3.2)) };
  }
  // BP-05a agent 16 (step-0 pattern extractor): its structured answer, two shared facts.
  if (request.schema_name === "step0_pattern" && !request.scenario) {
    return {
      id: "msg_fake_pattern",
      type: "message",
      role: "assistant",
      model,
      content: [
        {
          type: "text",
          text: JSON.stringify({
            facts: [
              { text: "They sell to finance teams at companies with 50 to 500 staff." },
              { text: "They moved to a new billing tool in the last year." },
            ],
          }),
        },
      ],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 240, output_tokens: 48 },
    };
  }
  switch (request.scenario) {
    case "rate_limit":
      return {
        type: "error",
        error: { type: "rate_limit_error", message: "rate limit exceeded" },
        http_status: 429,
        retry_after_seconds: 30,
      };
    case "overloaded":
      return {
        type: "error",
        error: { type: "overloaded_error", message: "overloaded" },
        http_status: 529,
      };
    case "spend_limit":
      // The founder's Console/tier spend cap (AI-15): 429, no retry-after, details.error_code.
      return {
        type: "error",
        error: {
          type: "rate_limit_error",
          message: "You have reached your API usage limits: please raise your spend limit.",
          details: { error_code: "enforced_spend_limit_reached" },
        },
        request_id: "req_fake_spend",
        http_status: 429,
      };
    case "user_spend_limit":
      // A spend limit the founder set (AI-16): 400 invalid_request_error with this prefix.
      return {
        type: "error",
        error: {
          type: "invalid_request_error",
          message: "You have reached your specified API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.",
        },
        http_status: 400,
      };
    case "cached":
      // Usage with cache writes/reads and web searches (AI-23).
      return {
        id: "msg_fake_cached",
        type: "message",
        role: "assistant",
        model,
        content: [{ type: "text", text: "ok" }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: {
          input_tokens: 100,
          output_tokens: 200,
          cache_creation_input_tokens: 1000,
          cache_read_input_tokens: 5000,
          cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 0 },
          server_tool_use: { web_search_requests: 3 },
        },
      };
    case "refusal":
      return {
        id: "msg_fake_refusal",
        type: "message",
        role: "assistant",
        model,
        content: [{ type: "text", text: "" }],
        stop_reason: "refusal",
        stop_sequence: null,
        usage: { input_tokens: 9, output_tokens: 0 },
      };
    case "max_tokens":
      return {
        id: "msg_fake_trunc",
        type: "message",
        role: "assistant",
        model,
        content: [{ type: "text", text: "truncat" }],
        stop_reason: "max_tokens",
        stop_sequence: null,
        usage: { input_tokens: 9, output_tokens: 4 },
      };
    case "web_search":
      return {
        id: "msg_fake_ws",
        type: "message",
        role: "assistant",
        model,
        content: [
          { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "acme corp" } },
          {
            type: "web_search_tool_result",
            tool_use_id: "srvtoolu_1",
            content: [{ type: "web_search_result", url: "https://acme.example", title: "Acme", page_age: null }],
          },
          { type: "text", text: "Acme makes widgets." },
        ],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 20, output_tokens: 15, server_tool_use: { web_search_requests: 1 } },
      };
    default:
      return {
        id: "msg_fake_ok",
        type: "message",
        role: "assistant",
        model,
        content: [{ type: "text", text: "ok" }],
        stop_reason: "end_turn",
        stop_sequence: null,
        usage: { input_tokens: 12, output_tokens: 6 },
      };
  }
}
