// AI-01: stop_reason:"refusal" (HTTP 200) must never be treated as success.
import { describe, expect, it } from "vitest";
import { callModel } from "@/lib/ai/client";
import { scripted, deps, okBody } from "../support/ai";

describe("AI-01 refusal is recorded, never a success", () => {
  it("records outcome=refused with stop_details and writes no evidence text", async () => {
    const { transport } = scripted([
      {
        status: 200,
        body: {
          ...okBody("refusal", [{ type: "text", text: "" }]),
          stop_details: { type: "refusal", category: "reasoning_extraction", explanation: "declined" },
        },
      },
    ]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(transport));
    expect(r.outcome).toBe("refused");
    expect(r.text).toBeNull();
    expect(r.stopDetails?.category).toBe("reasoning_extraction");
  });
});
