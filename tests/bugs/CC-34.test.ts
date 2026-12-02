// CC-34: every acceptance test carries an @spec: tag that resolves to a prompt or
// doc line; an untagged acceptance file must be rejected.
import { describe, expect, it } from "vitest";
import { checkSpecTags } from "../../tooling/checks/spec-tags.mjs";
import { fixture, ROOT } from "../support/helpers";

describe("CC-34 @spec traceability", () => {
  it("flags an acceptance file with no @spec tag", () => {
    const r = checkSpecTags({ paths: [fixture("untagged-acceptance.test.ts")], root: ROOT });
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/untagged-acceptance/);
  });

  it("flags an @spec tag pointing at a file that does not exist", () => {
    const r = checkSpecTags({
      inline: [{ name: "x.test.ts", text: "// @spec: prompts/DOES-NOT-EXIST.md\nit('x',()=>{})" }],
      root: ROOT,
    });
    expect(r.ok).toBe(false);
  });
});
