// SEC-25: pnpm supply-chain policy (minimumReleaseAge >= 1440, onlyBuiltDependencies
// allowlist) must be present in pnpm-workspace.yaml.
import { describe, expect, it } from "vitest";
import { checkSupplyChainPolicy } from "../../tooling/checks/supply-chain.mjs";
import { ROOT } from "../support/helpers";
import path from "node:path";

describe("SEC-25 supply-chain policy", () => {
  it("passes the project's hardened pnpm-workspace.yaml", () => {
    const r = checkSupplyChainPolicy(path.join(ROOT, "pnpm-workspace.yaml"));
    expect(r.ok, r.violations.join("\n")).toBe(true);
  });

  it("flags a workspace missing the policy", () => {
    const r = checkSupplyChainPolicy({ text: "packages:\n  - '.'\n" });
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/minimumReleaseAge|onlyBuiltDependencies/);
  });
});
