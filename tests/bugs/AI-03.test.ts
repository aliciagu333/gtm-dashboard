// AI-03: on max_tokens with a dangling tool_use, the tool executor is not invoked and
// callModel retries once with 2x max_tokens (retry count 1).
import { describe, expect, it } from "vitest";
import { callModel } from "@/lib/ai/client";
import { scripted, deps, okBody } from "../support/ai";

describe("AI-03 max_tokens truncation never executes a dangling tool_use", () => {
  it("drops the dangling tool_use and retries once with doubled max_tokens", async () => {
    const trunc = {
      status: 200,
      body: okBody("max_tokens", [
        { type: "text", text: "half a sen" },
        { type: "tool_use", id: "toolu_1", name: "save_card", input: {} },
      ]),
    };
    const { transport, calls } = scripted([trunc, trunc]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 64 }, deps(transport));
    expect(r.outcome).toBe("truncated");
    expect(r.toolUseDropped).toBe(true);
    expect(r.tokenRetries).toBe(1);
    expect(calls()).toBe(2);
  });
});
