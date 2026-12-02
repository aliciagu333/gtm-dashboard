// CC-18: exactly one lockfile (pnpm); a stray npm/yarn lockfile must be rejected.
import { describe, expect, it } from "vitest";
import { checkSingleLockfile } from "../../tooling/checks/supply-chain.mjs";
import { fixture, ROOT } from "../support/helpers";

describe("CC-18 single-lockfile rule", () => {
  it("flags a second (npm) lockfile", () => {
    const r = checkSingleLockfile({ root: ROOT, extraRoots: [fixture("extra-lockfile")] });
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toMatch(/package-lock\.json/);
  });

  it("passes with only pnpm-lock.yaml at the project root", () => {
    const r = checkSingleLockfile({ root: ROOT });
    expect(r.ok).toBe(true);
  });
});
