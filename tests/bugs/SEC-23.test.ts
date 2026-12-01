// SEC-23: every third-party GitHub Action must be pinned to a full commit SHA.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { lintWorkflow } from "../../tooling/checks/workflow-lint.mjs";
import { fixture } from "../support/helpers";

describe("SEC-23 action SHA pinning", () => {
  it("flags an action referenced by tag", () => {
    const r = lintWorkflow(
      readFileSync(fixture("workflows", "unpinned-action.yml"), "utf8"),
      "unpinned-action.yml",
    );
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/some\/evil-action@v1|not pinned/);
  });

  it("passes a SHA-pinned workflow", () => {
    const r = lintWorkflow(
      readFileSync(fixture("workflows", "good-workflow.yml"), "utf8"),
      "good-workflow.yml",
    );
    expect(r.ok, r.violations.join("\n")).toBe(true);
  });
});
