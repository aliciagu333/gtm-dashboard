// CC-36: a fake that drifts from a recorded real response must be caught by the
// contract comparison (and naming the missing path).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { missingPaths } from "../../tooling/checks/contract.mjs";
import { handle as anthropic } from "@/fakes/anthropic";
import { fixture } from "../support/helpers";

describe("CC-36 fake/recorded contract", () => {
  it("flags a recorded response the fake cannot reproduce", () => {
    const rec = JSON.parse(
      readFileSync(fixture("fake-drift", "anthropic-extra-field.json"), "utf8"),
    );
    const actual = anthropic(rec.request);
    const missing = missingPaths(rec.response, actual);
    expect(missing.length).toBeGreaterThan(0);
    expect(missing.join("\n")).toMatch(/cache_read_input_tokens/);
  });

  it("the real fake reproduces the recorded success shape", () => {
    const actual = anthropic({ op: "messages.create", model: "claude-opus-4-8", max_tokens: 8 }) as Record<string, unknown>;
    const expected = { id: "x", type: "message", role: "assistant", model: "m", content: [{ type: "text", text: "" }], stop_reason: "end_turn", usage: { input_tokens: 0, output_tokens: 0 } };
    expect(missingPaths(expected, actual)).toEqual([]);
  });
});
