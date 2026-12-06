// AI-72: a revoked key (401) and a no-credit error each produce the right plain message and
// are not retried; nothing else breaks.
import { describe, expect, it } from "vitest";
import { classifyError } from "@/lib/ai/errors";

describe("AI-72 auth and billing errors are classified with plain messages", () => {
  it("401 is an auth error, not retryable", () => {
    const c = classifyError({ http_status: 401, error: { type: "authentication_error", message: "invalid x-api-key" } });
    expect(c.kind).toBe("auth");
    expect(c.retryable).toBe(false);
    expect(c.message).toBe("This key didn't work");
  });

  it("a credit-balance error is no_credit, not retryable", () => {
    const c = classifyError({ http_status: 400, error: { type: "invalid_request_error", message: "Your credit balance is too low to access the API." } });
    expect(c.kind).toBe("no_credit");
    expect(c.retryable).toBe(false);
    expect(c.message).toBe("Your Anthropic account has no credit left");
  });

  it("429 and 529 are retryable", () => {
    expect(classifyError({ http_status: 429, error: { type: "rate_limit_error" }, retry_after_seconds: 3 }).retryable).toBe(true);
    expect(classifyError({ http_status: 529, error: { type: "overloaded_error" } }).retryable).toBe(true);
  });
});
