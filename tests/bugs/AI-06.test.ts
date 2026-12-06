// AI-06: an empty end_turn response is an error (empty_response), not a valid draft.
import { describe, expect, it } from "vitest";
import { callModel } from "@/lib/ai/client";
import { scripted, deps, okBody } from "../support/ai";

describe("AI-06 empty response is an error", () => {
  it("returns empty_response and no text when content is empty", async () => {
    const { transport } = scripted([{ status: 200, body: okBody("end_turn", []) }]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(transport));
    expect(r.outcome).toBe("empty");
    expect(r.errorCode).toBe("empty_response");
    expect(r.text).toBeNull();
  });

  it("treats a whitespace-only text block as empty", async () => {
    const { transport } = scripted([{ status: 200, body: okBody("end_turn", [{ type: "text", text: "   " }]) }]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(transport));
    expect(r.outcome).toBe("empty");
  });
});
