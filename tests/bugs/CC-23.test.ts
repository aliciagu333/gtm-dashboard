// CC-23: a self-reviewing agent is fooled by its own rationale — so a fresh-context
// reviewer is required per prompt. Prove the reviewer agent is defined and checks
// correctness against the prompt and the tests-first lock.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";

describe("CC-23 independent reviewer required", () => {
  it("reviewer agent exists and checks correctness + tests-first", () => {
    const r = readFileSync(path.join(ROOT, ".claude", "agents", "reviewer.md"), "utf8");
    expect(r).toMatch(/acceptance test/i);
    expect(r).toMatch(/tests first|tests-first/i);
    expect(r).toMatch(/correctness/i);
  });
});
