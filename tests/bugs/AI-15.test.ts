// AI-15: a 429 from the founder's Anthropic spend limit (error_code
// `enforced_spend_limit_reached`, no retry-after) must NOT be retried forever. It is classified
// as a non-retryable "spend_paused" state so the queue pauses and a plain banner is shown. The
// model client makes 0 retries and surfaces errorCode "spend_paused".
import { describe, expect, it } from "vitest";
import { classifyError, SPEND_PAUSED_MESSAGE } from "@/lib/ai/errors";
import { callModel } from "@/lib/ai/client";
import { scripted, deps } from "../support/ai";

const spendLimit429 = {
  type: "error",
  error: { type: "rate_limit_error", error_code: "enforced_spend_limit_reached", message: "spend limit reached" },
};

describe("AI-15 spend-limit 429 is a non-retryable pause, not an endless retry", () => {
  it("classifyError maps the 429 spend-limit code to spend_paused (non-retryable)", () => {
    const c = classifyError({ status: 429, headers: {}, body: spendLimit429 });
    expect(c.kind).toBe("spend_paused");
    expect(c.retryable).toBe(false);
    expect(c.retryAfterMs).toBeNull();
    expect(c.message).toBe(SPEND_PAUSED_MESSAGE);
  });

  it("the model client makes exactly one attempt (0 retries) and reports spend_paused", async () => {
    const { transport, calls } = scripted([{ status: 429, body: spendLimit429 }]);
    const res = await callModel(
      { tier: "small", messages: [{ role: "user", content: "hi" }], maxTokens: 16 },
      deps(transport),
    );
    expect(res.outcome).toBe("error");
    expect(res.errorCode).toBe("spend_paused");
    expect(res.attempts).toBe(1);
    expect(calls()).toBe(1);
  });
});
