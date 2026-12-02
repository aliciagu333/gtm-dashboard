import { readFileSync } from "node:fs";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { classifyAddedPackages } from "../../tooling/checks/new-packages.mjs";
import { lintWorkflow } from "../../tooling/checks/workflow-lint.mjs";
import { scanSecrets, scanPublicEnvNames } from "../../tooling/checks/secret-scan.mjs";
import { fixture } from "../support/helpers";

describe("BR-9 supply chain + secrets", () => {
  // @spec: prompts/BP-00a-build-rails.md "a new dependency that does not exist on npm, is under 14 days old, or is not on the approved list"
  it("fails a new dependency that is nonexistent, too new, or unapproved", () => {
    const now = Date.parse("2026-12-01T00:00:00Z");
    expect(classifyAddedPackages({ added: { ghost: "1.0.0" }, approved: [], registry: { ghost: null }, now }).ok).toBe(false);
    expect(classifyAddedPackages({ added: { fresh: "1.0.0" }, approved: ["fresh"], registry: { fresh: { versions: { "1.0.0": "2026-11-30T00:00:00Z" } } }, now }).ok).toBe(false);
    expect(classifyAddedPackages({ added: { old: "1.0.0" }, approved: [], registry: { old: { versions: { "1.0.0": "2000-01-01T00:00:00Z" } } }, now }).ok).toBe(false);
  });

  // @spec: prompts/BP-00a-build-rails.md "a workflow using an action by tag instead of commit SHA, or `pull_request_target`"
  it("fails a workflow using a tag ref or pull_request_target", () => {
    expect(lintWorkflow(readFileSync(fixture("workflows", "unpinned-action.yml"), "utf8"), "u").ok).toBe(false);
    expect(lintWorkflow(readFileSync(fixture("workflows", "pull-request-target.yml"), "utf8"), "p").ok).toBe(false);
  });

  // @spec: prompts/BP-00a-build-rails.md "a planted fake secret in a fixture or a `NEXT_PUBLIC_` variable named like a key"
  it("fails a planted secret and a NEXT_PUBLIC var named like a key", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "gtm-acc-secret-"));
    try {
      const key = ["sk", "ant", "api03", "Z".repeat(40)].join("-");
      writeFileSync(path.join(dir, "x.ts"), `const k="${key}"\n`);
      expect(scanSecrets({ paths: [dir] }).ok).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(scanPublicEnvNames(["NEXT_PUBLIC_ANTHROPIC_API_KEY"]).ok).toBe(false);
    expect(scanPublicEnvNames(["NEXT_PUBLIC_APP_ENV"]).ok).toBe(true);
  });
});
