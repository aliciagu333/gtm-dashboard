// CC-14: a long prompt must not be partly implemented. Every acceptance test in
// this prompt carries an @spec tag (the traceability floor); the trace check over
// tests/acceptance proves full coverage, and flags any untagged assertion.
import { describe, expect, it } from "vitest";
import path from "node:path";
import { checkSpecTags } from "../../tooling/checks/spec-tags.mjs";
import { ROOT } from "../support/helpers";

describe("CC-14 requirement traceability", () => {
  it("every committed acceptance test is tagged and resolves", () => {
    const r = checkSpecTags({ dir: path.join(ROOT, "tests", "acceptance"), root: ROOT });
    expect(r.ok, r.violations.join("\n")).toBe(true);
  });

  it("flags an untagged assertion", () => {
    const r = checkSpecTags({
      inline: [{ name: "a.test.ts", text: "it('no tag',()=>{expect(1).toBe(1)})" }],
      root: ROOT,
    });
    expect(r.ok).toBe(false);
  });
});
