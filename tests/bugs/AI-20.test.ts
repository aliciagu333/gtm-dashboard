// AI-20: exactly one retry policy. A 529 storm produces the configured max attempts (3),
// never a product of SDK x job x loop retries.
import { describe, expect, it } from "vitest";
import { callModel } from "@/lib/ai/client";
import { MAX_ATTEMPTS } from "@/lib/ai/retry";
import { scripted, deps } from "../support/ai";

describe("AI-20 retries are not multiplicative", () => {
  it("a permanent 529 yields exactly MAX_ATTEMPTS calls", async () => {
    const { transport, calls } = scripted([
      { status: 529, body: { type: "error", error: { type: "overloaded_error", message: "overloaded" }, http_status: 529 } },
    ]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(transport));
    expect(r.outcome).toBe("error");
    expect(calls()).toBe(MAX_ATTEMPTS);
    expect(r.attempts).toBe(MAX_ATTEMPTS);
    expect(MAX_ATTEMPTS).toBe(3);
  });
});
