// CC-28 (BP-09b, browser-first per D421): nobody merges or deploys on a "felt done". Alicia
// delegated the production click, so the guard is structural: only a green protected `main`
// CI run deploys (verify + all three e2e engines), production waits for staging, and the
// first production deploy or a status.json change prints a plain summary for her to read.
import { describe, expect, it } from "vitest";
import { readWorkflow, jobs, needsOf, ifOf, triggers } from "../support/workflow";

describe("CC-28 a deploy needs green CI, never a feeling", () => {
  it("the deploy caller needs verify and e2e, runs only on success, only on main", () => {
    const ci = readWorkflow("ci.yml");
    const caller = [...jobs(ci).values()].find((j) => /uses:\s*\.\/\.github\/workflows\/deploy\.yml/.test(j));
    expect(caller, "ci.yml calls deploy.yml").toBeDefined();
    expect(needsOf(caller!)).toEqual(expect.arrayContaining(["verify", "e2e"]));
    expect(ifOf(caller!)).not.toMatch(/always\(\)|!cancelled\(\)|failure\(\)/);
    expect(ifOf(caller!)).toMatch(/refs\/heads\/main/);
  });

  it("deploy.yml has no trigger of its own that could skip CI", () => {
    const on = triggers(readWorkflow("deploy.yml"));
    expect(on).toMatch(/workflow_call/);
    expect(on).not.toMatch(/\b(push|pull_request|workflow_dispatch|workflow_run|schedule)\b/);
  });

  it("deploy.yml writes the deploy summary to the job summary", () => {
    expect(readWorkflow("deploy.yml")).toMatch(/GITHUB_STEP_SUMMARY/);
  });
});
