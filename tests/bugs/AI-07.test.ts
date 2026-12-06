// AI-07: never assume content[0] is text; select the text block by type.
import { describe, expect, it } from "vitest";
import { selectTextBlock } from "@/lib/ai/client";

describe("AI-07 parser selects the text block by type", () => {
  it("returns the text block when a thinking block comes first", () => {
    const blocks = [
      { type: "thinking", thinking: "hmm" },
      { type: "text", text: "the answer" },
    ];
    expect(selectTextBlock(blocks)?.text).toBe("the answer");
  });

  it("returns null when there is no text block", () => {
    expect(selectTextBlock([{ type: "tool_use", id: "t", name: "x", input: {} }])).toBeNull();
  });
});
