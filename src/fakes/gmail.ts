/**
 * Fake Gmail API (browser-direct with the founder's own sign-in: send + read).
 * Reproduces tests/contracts/recorded/gmail.json (CC-36). Deterministic.
 */
export interface FakeRequest {
  op?: string;
  scenario?: string;
  [k: string]: unknown;
}

export function handle(request: FakeRequest): unknown {
  switch (request.op) {
    case "messages.send":
      if (request.scenario === "rate_limit") {
        return { error: { code: 429, message: "User-rate limit exceeded", status: "RESOURCE_EXHAUSTED" } };
      }
      return { id: "18f1", threadId: "18f1", labelIds: ["SENT"] };
    case "history.list":
      return { historyId: "1042", history: [{ id: "1041", messages: [{ id: "18f2", threadId: "18f2" }] }] };
    case "messages.list":
      return { messages: [{ id: "18f3", threadId: "18f3" }], resultSizeEstimate: 1 };
    case "labels.list":
      return { labels: [{ id: "SENT", name: "SENT", type: "system" }] };
    default:
      return { error: { code: 400, message: "unknown op", status: "INVALID_ARGUMENT" } };
  }
}
