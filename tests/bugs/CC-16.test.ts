// CC-16: dependency versions must be exact pins (no ranges) so a clean install is
// reproducible.
import { describe, expect, it } from "vitest";
import { checkExactPins } from "../../tooling/checks/supply-chain.mjs";
import { fixture, ROOT } from "../support/helpers";
import path from "node:path";

describe("CC-16 exact version pins", () => {
  it("flags caret/tilde ranges", () => {
    const r = checkExactPins(fixture("ranged-dep.package.json"));
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/left-pad|lodash/);
  });

  it("passes the project's own exact-pinned package.json", () => {
    const r = checkExactPins(path.join(ROOT, "package.json"));
    expect(r.ok).toBe(true);
  });
});
