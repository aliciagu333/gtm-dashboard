// CC-27: tautological TDD is caught by mutation testing on the safety core. The
// Stryker config must break at >=80% and mutate the safety-core globs from
// tooling/mutation-scope.json.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";

describe("CC-27 mutation testing configured", () => {
  it("stryker breaks below 80% on the safety core", () => {
    const conf = JSON.parse(readFileSync(path.join(ROOT, "stryker.conf.json"), "utf8"));
    expect(conf.thresholds?.break).toBe(80);
    expect(Array.isArray(conf.mutate)).toBe(true);
    expect(conf.mutate.length).toBeGreaterThan(0);
  });

  it("the mutation scope lists safety modules with activating prompts", () => {
    const scope = JSON.parse(readFileSync(path.join(ROOT, "tooling", "mutation-scope.json"), "utf8"));
    expect(Array.isArray(scope.modules)).toBe(true);
    expect(scope.modules.length).toBeGreaterThan(0);
    for (const m of scope.modules) {
      expect(m).toHaveProperty("glob");
      expect(m).toHaveProperty("activatedBy");
    }
  });
});
