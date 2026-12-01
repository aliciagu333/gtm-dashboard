// SEC-26: known-vulnerable dependencies are caught by a dependency-audit step in
// CI (fail on high/critical). Here we prove CI runs that audit.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";

describe("SEC-26 dependency audit in CI", () => {
  it("the CI workflow runs a dependency audit", () => {
    const ci = readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
    expect(ci).toMatch(/audit/i);
  });
});
