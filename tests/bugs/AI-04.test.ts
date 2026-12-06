// AI-04: model_context_window_exceeded is treated as truncated, not a normal end.
import { describe, expect, it } from "vitest";
import { callModel } from "@/lib/ai/client";
import { scripted, deps, okBody } from "../support/ai";

describe("AI-04 context-window overflow is truncated", () => {
  it("marks the result truncated", async () => {
    const { transport } = scripted([
      { status: 200, body: okBody("model_context_window_exceeded", [{ type: "text", text: "partial" }]) },
    ]);
    const r = await callModel({ tier: "small", messages: [], maxTokens: 128 }, deps(transport));
    expect(r.outcome).toBe("truncated");
  });
});
