// SEC-24: pull_request_target / workflow_run pwn requests must be rejected.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { lintWorkflow } from "../../tooling/checks/workflow-lint.mjs";
import { fixture } from "../support/helpers";

describe("SEC-24 dangerous triggers", () => {
  it("flags pull_request_target", () => {
    const r = lintWorkflow(
      readFileSync(fixture("workflows", "pull-request-target.yml"), "utf8"),
      "pull-request-target.yml",
    );
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/pull_request_target/);
  });
});
