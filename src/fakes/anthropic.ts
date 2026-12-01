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
