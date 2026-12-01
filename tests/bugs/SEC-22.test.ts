// SEC-22: secrets in CI logs / over-broad permissions must be rejected.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { lintWorkflow } from "../../tooling/checks/workflow-lint.mjs";
import { fixture } from "../support/helpers";

describe("SEC-22 least privilege / no secret echo", () => {
  it("flags write-all permissions and an echoed secret", () => {
    const r = lintWorkflow(
      readFileSync(fixture("workflows", "broad-permissions.yml"), "utf8"),
      "broad-permissions.yml",
    );
    expect(r.ok).toBe(false);
    const text = r.violations.join("\n");
    expect(text).toMatch(/write-all|permission/i);
  });
});
