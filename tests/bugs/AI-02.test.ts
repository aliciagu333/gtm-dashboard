// AI-02: no schema property name or description may match /reason(ing)? step/i.
import { describe, expect, it } from "vitest";
import { REQUEST_SHAPES, lintReasoning } from "@/lib/ai/schemas";

describe("AI-02 schema registry has no reasoning-step fields", () => {
  it("the real request shapes are clean", () => {
    expect(lintReasoning(REQUEST_SHAPES)).toEqual([]);
  });

  it("flags a planted step-by-step-reasoning field", () => {
    const bad = [
      {
        name: "bad",
        schema: {
          type: "object",
          properties: { step_by_step_reasoning: { type: "string", description: "explain your reasoning step by step" } },
          required: ["step_by_step_reasoning"],
        },
      },
    ];
    expect(lintReasoning(bad).length).toBeGreaterThan(0);
  });
});
