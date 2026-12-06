// AI-16: a user-set spend limit can also return 400 invalid_request_error with a message that
// begins "You have reached your specified API usage limits". That must be read as the same
// spend_paused state, not as a code bug — otherwise the Owner never learns the limit was hit.
import { describe, expect, it } from "vitest";
import { classifyError, SPEND_PAUSED_MESSAGE } from "@/lib/ai/errors";

const spendLimit400 = {
  type: "error",
  error: {
    type: "invalid_request_error",
    message: "You have reached your specified API usage limits. Increase your limit in the console.",
  },
};

describe("AI-16 spend-limit 400 is spend_paused, not a bug", () => {
  it("maps the 400 message prefix to spend_paused (non-retryable)", () => {
    const c = classifyError({ status: 400, headers: {}, body: spendLimit400 });
    expect(c.kind).toBe("spend_paused");
    expect(c.retryable).toBe(false);
    expect(c.message).toBe(SPEND_PAUSED_MESSAGE);
  });

  it("an ordinary 400 invalid_request_error is still a bad_request, not spend_paused", () => {
    const c = classifyError({
      status: 400,
      headers: {},
      body: { type: "error", error: { type: "invalid_request_error", message: "max_tokens: field required" } },
    });
    expect(c.kind).toBe("bad_request");
  });
});
