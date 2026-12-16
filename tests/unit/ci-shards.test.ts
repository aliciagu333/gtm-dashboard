// D186: CI runs the mutation rung and the three browser e2e jobs as parallel shards.
// These tests prove the sharding can never weaken a gate: every file / test is covered
// exactly once, the 80% mutation break is applied to the merged score (not per shard),
// a missing, failing or flaky shard fails its engine, and the merged ladder still
// fails an activated rung that ran 0 tests. The 4 required check names stay the same.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  partitionFiles,
  mutationCounts,
  mergeMutation,
  gateE2e,
  mergeLadder,
  partialOutPath,
  isDocsOnly,
  changedFiles,
  shardStrykerConfig,
  strykerMode,
  prScope,
} from "../../tooling/ci-shards.mjs";
import { rungRecord } from "../../tooling/verify.mjs";
import { excludedFiles, checkExclusions, readExclusions } from "../../tooling/ci-exclusions.mjs";
import { ROOT, makeTempRepo } from "../support/helpers";

const mutant = (status: string) => ({ id: Math.random().toString(36), status });
const report = (files: Record<string, string[]>) => ({
  files: Object.fromEntries(Object.entries(files).map(([f, ss]) => [f, { mutants: ss.map(mutant) }])),
});

describe("partitionFiles (mutation shards)", () => {
  const files = [
    { path: "src/a.ts", size: 900 },
    { path: "src/b.ts", size: 100 },
    { path: "src/c.ts", size: 500 },
    { path: "src/d.ts", size: 450 },
    { path: "src/e.ts", size: 50 },
  ];

  it("covers every file exactly once across shards", () => {
    for (const n of [1, 2, 3, 4, 7]) {
      const shards = partitionFiles(files, n);
      expect(shards).toHaveLength(n);
      const all = shards.flat().sort();
      expect(all).toEqual(files.map((f) => f.path).sort());
    }
  });

  it("is deterministic regardless of input order and balances by size", () => {
    const a = partitionFiles(files, 2);
    const b = partitionFiles([...files].reverse(), 2);
    expect(a).toEqual(b);
    const size = (s: string[]) => s.reduce((t, p) => t + files.find((f) => f.path === p)!.size, 0);
    expect(Math.abs(size(a[0]) - size(a[1]))).toBeLessThanOrEqual(900);
    expect(a[0]).toContain("src/a.ts");
    expect(a[0]).not.toContain("src/c.ts");
  });

  it("rejects a shard count below 1", () => {
    expect(() => partitionFiles(files, 0)).toThrow();
  });
});

describe("mergeMutation (score over all shards, same 80% break)", () => {
  const allFiles = ["src/a.ts", "src/b.ts"];

  it("computes Stryker's score: (killed+timeout)/(killed+timeout+survived+noCoverage)", () => {
    const c = mutationCounts([
      report({ "src/a.ts": ["Killed", "Killed", "Timeout", "Survived", "NoCoverage", "CompileError", "Ignored"] }),
    ]);
    expect(c.total).toBe(7);
    expect(c.detected).toBe(3);
    expect(c.valid).toBe(5);
    expect(c.score).toBeCloseTo(60, 5);
  });

  it("passes at or above the break when shards together cover every file", () => {
    const r = mergeMutation({
      allFiles,
      breakAt: 80,
      shards: [
        { index: 1, assigned: ["src/a.ts"], exitCode: 0, report: report({ "src/a.ts": ["Killed", "Killed", "Killed", "Killed"] }) },
        { index: 2, assigned: ["src/b.ts"], exitCode: 0, report: report({ "src/b.ts": ["Killed", "Survived"] }) },
      ],
    });
    // 5 of 6 detected = 83.3% even though shard 2 alone is 50%: the break applies to the merge.
    expect(r.failed).toBe(0);
    expect(r.testsRun).toBe(6);
  });

  it("fails below the break even when one shard alone is above it", () => {
    const r = mergeMutation({
      allFiles,
      breakAt: 80,
      shards: [
        { index: 1, assigned: ["src/a.ts"], exitCode: 0, report: report({ "src/a.ts": ["Killed", "Killed", "Killed", "Killed", "Killed"] }) },
        { index: 2, assigned: ["src/b.ts"], exitCode: 0, report: report({ "src/b.ts": ["Survived", "Survived", "NoCoverage"] }) },
      ],
    });
    expect(r.failed).toBe(1);
    expect(r.detail).toMatch(/62\.5|below/);
  });

  it("fails when a file in the mutate scope was assigned to no shard", () => {
    const r = mergeMutation({
      allFiles,
      breakAt: 80,
      shards: [{ index: 1, assigned: ["src/a.ts"], exitCode: 0, report: report({ "src/a.ts": ["Killed"] }) }],
    });
    expect(r.failed).toBe(1);
    expect(r.detail).toMatch(/src\/b\.ts/);
  });

  it("fails when a file is assigned twice, a shard report is missing, or a shard crashed", () => {
    const ok = report({ "src/a.ts": ["Killed"] });
    const twice = mergeMutation({
      allFiles,
      breakAt: 80,
      shards: [
        { index: 1, assigned: ["src/a.ts", "src/b.ts"], exitCode: 0, report: report({ "src/a.ts": ["Killed"], "src/b.ts": ["Killed"] }) },
        { index: 2, assigned: ["src/b.ts"], exitCode: 0, report: report({ "src/b.ts": ["Killed"] }) },
      ],
    });
    expect(twice.failed).toBe(1);
    const missing = mergeMutation({
      allFiles: ["src/a.ts"],
      breakAt: 80,
      shards: [{ index: 1, assigned: ["src/a.ts"], exitCode: 0, report: null }],
    });
    expect(missing.failed).toBe(1);
    const crashed = mergeMutation({
      allFiles: ["src/a.ts"],
      breakAt: 80,
      shards: [{ index: 1, assigned: ["src/a.ts"], exitCode: 2, report: ok }],
    });
    expect(crashed.failed).toBe(1);
  });

  it("fails when a shard report holds a file it was not assigned", () => {
    const r = mergeMutation({
      allFiles: ["src/a.ts"],
      breakAt: 80,
      shards: [{ index: 1, assigned: ["src/a.ts"], exitCode: 0, report: report({ "src/a.ts": ["Killed"], "src/z.ts": ["Killed"] }) }],
    });
    expect(r.failed).toBe(1);
  });
});

describe("gateE2e (one engine, all its shards)", () => {
  const stats = (expected: number, unexpected = 0, flaky = 0, skipped = 0) => ({ expected, unexpected, flaky, skipped });

  it("passes when every shard is green and the counts add up to the full list", () => {
    const r = gateE2e({
      browser: "webkit",
      expectedTotal: 35,
      shardCount: 2,
      shards: [
        { index: 1, exitCode: 0, stats: stats(18), errors: [] },
        { index: 2, exitCode: 0, stats: stats(16, 0, 0, 1), errors: [] },
      ],
    });
    expect(r.failed).toBe(0);
    expect(r.testsRun).toBe(34);
  });

  it("fails on a missing shard, a count mismatch, a failure, a flaky test or a global error", () => {
    const base = { browser: "firefox", expectedTotal: 35, shardCount: 2 };
    expect(gateE2e({ ...base, shards: [{ index: 1, exitCode: 0, stats: stats(35), errors: [] }] }).failed).toBe(1);
    expect(
      gateE2e({ ...base, shards: [
        { index: 1, exitCode: 0, stats: stats(18), errors: [] },
        { index: 2, exitCode: 0, stats: stats(10), errors: [] },
      ] }).failed,
    ).toBe(1);
    expect(
      gateE2e({ ...base, shards: [
        { index: 1, exitCode: 1, stats: stats(17, 1), errors: [] },
        { index: 2, exitCode: 0, stats: stats(17), errors: [] },
      ] }).failed,
    ).toBe(1);
    expect(
      gateE2e({ ...base, shards: [
        { index: 1, exitCode: 0, stats: stats(17, 0, 1), errors: [] },
        { index: 2, exitCode: 0, stats: stats(17), errors: [] },
      ] }).failed,
    ).toBe(1);
    expect(
      gateE2e({ ...base, shards: [
        { index: 1, exitCode: 0, stats: stats(18), errors: [{ message: "webServer exited" }] },
        { index: 2, exitCode: 0, stats: stats(17), errors: [] },
      ] }).failed,
    ).toBe(1);
  });

  it("fails an engine with zero tests listed (the e2e rung is active)", () => {
    expect(gateE2e({ browser: "chromium", expectedTotal: 0, shardCount: 1, shards: [{ index: 1, exitCode: 0, stats: stats(0), errors: [] }] }).failed).toBe(1);
  });
});

describe("mergeLadder (the verify check over all parts)", () => {
  const core = {
    mode: "full",
    bp: "",
    fingerprint: "abc",
    rungs: [
      { name: "checks", applicable: true, testsRun: 17, failed: 0, seconds: 1 },
      { name: "unit", applicable: true, testsRun: 58, failed: 0, seconds: 1 },
      { name: "bugs", applicable: true, testsRun: 271, failed: 0, seconds: 1 },
    ],
  };

  it("puts e2e and mutation back in ladder order and passes when all are green", () => {
    const r = mergeLadder({
      core,
      external: { e2e: { testsRun: 105, failed: 0 }, mutation: { testsRun: 120, failed: 0 } },
      passingBps: ["BP-01b"],
    });
    expect(r.failed).toBe(0);
    const names = r.rungs.map((x: { name: string }) => x.name);
    expect(names.indexOf("e2e")).toBeLessThan(names.indexOf("mutation"));
    expect(names).toContain("unit");
  });

  it("fails when a sharded rung failed or ran 0 tests after activation", () => {
    expect(
      mergeLadder({ core, external: { e2e: { testsRun: 105, failed: 1 }, mutation: { testsRun: 120, failed: 0 } }, passingBps: ["BP-01b"] }).failed,
    ).toBeGreaterThan(0);
    const zero = mergeLadder({ core, external: { e2e: { testsRun: 105, failed: 0 }, mutation: { testsRun: 0, failed: 0 } }, passingBps: ["BP-01b"] });
    expect(zero.failed).toBeGreaterThan(0);
    expect(zero.inactive_rungs_after_activation).toContain("mutation");
  });

  it("passes a scoped PR run whose core unit rung selected 0 tests (D204)", () => {
    const unit = rungRecord({ name: "unit", applicable: true, testsRun: 0, failed: 0, seconds: 1, scoped: true, detail: "x" });
    expect(unit).toEqual({ name: "unit", applicable: true, testsRun: 0, failed: 0, seconds: 1, scoped: true });
    const scopedCore = { ...core, rungs: [core.rungs[0], unit, core.rungs[2]] };
    const r = mergeLadder({ core: scopedCore, external: { e2e: { testsRun: 6, failed: 0 }, mutation: { testsRun: 120, failed: 0 } }, passingBps: ["BP-01b"] });
    expect(r.inactive_rungs_after_activation).not.toContain("unit");
    const unscoped = { ...core, rungs: [core.rungs[0], rungRecord({ ...unit, scoped: undefined }), core.rungs[2]] };
    expect(mergeLadder({ core: unscoped, external: { e2e: { testsRun: 6, failed: 0 }, mutation: { testsRun: 120, failed: 0 } }, passingBps: ["BP-01b"] }).inactive_rungs_after_activation).toContain("unit");
  });

  it("fails when the core ladder part is missing or itself failed", () => {
    expect(mergeLadder({ core: null, external: { e2e: { testsRun: 1, failed: 0 }, mutation: { testsRun: 1, failed: 0 } }, passingBps: [] }).failed).toBeGreaterThan(0);
    const bad = { ...core, rungs: [...core.rungs, { name: "lint", applicable: true, testsRun: 2, failed: 1, seconds: 1 }] };
    expect(mergeLadder({ core: bad, external: { e2e: { testsRun: 1, failed: 0 }, mutation: { testsRun: 1, failed: 0 } }, passingBps: [] }).failed).toBeGreaterThan(0);
  });
});

describe("partial ladder output", () => {
  it("never lets a partial run write .verify/result.json (the Stop hook's file)", () => {
    expect(() => partialOutPath(".verify/result.json")).toThrow();
    expect(() => partialOutPath(undefined)).toThrow();
    expect(partialOutPath(".verify/parts/core.json")).toMatch(/core\.json$/);
  });
});

describe("CI keeps the 4 required check names (D121 ruleset)", () => {
  const ci = readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");

  it("has a job named verify and an e2e matrix over the three engines", () => {
    expect(ci).toMatch(/^ {2}verify:\n(?: {4}.*\n)*? {4}name: verify\n/m);
    expect(ci).toMatch(/^ {2}e2e:\n(?: {4}.*\n)*? {4}name: e2e \(\$\{\{ matrix\.browser \}\}\)\n/m);
    expect(ci).toMatch(/browser: \[chromium, firefox, webkit\]/);
  });

  it("aggregating jobs still run (and fail) when a shard failed, never 'skipped'", () => {
    // A required check whose job is skipped counts as passing, so every aggregator must
    // run unless the workflow was cancelled.
    const jobs = ci.split(/^ {2}(?=[a-z0-9-]+:\n)/m);
    for (const id of ["verify", "e2e"]) {
      const job = jobs.find((j) => j.startsWith(`${id}:\n`));
      expect(job, id).toBeDefined();
      expect(job).toMatch(/if: \$\{\{ !cancelled\(\) \}\}/);
      expect(job).toMatch(/needs:/);
    }
  });
});

describe("docs-only changes (Alicia's audit #2, D186)", () => {
  const codeRefs = new Set(["docs/design/tokens.css"]);

  it("is docs-only when every changed file is under docs/ or prompts/, or a .md outside code dirs", () => {
    expect(isDocsOnly(["docs/DECISIONS.md", "prompts/BP-04a-x.md", "README.md", "docs/build_queue.json"], codeRefs)).toBe(true);
  });

  it("runs everything when any file is code, tests, tooling, CI, hooks or config", () => {
    for (const f of [
      "src/lib/ai/client.ts",
      "src/README.md",
      "tests/unit/x.test.ts",
      "tests/notes.md",
      "tooling/verify.mjs",
      ".github/workflows/ci.yml",
      ".claude/hooks/notes.md",
      "package.json",
      "pnpm-lock.yaml",
      "stryker.conf.json",
      "playwright.config.ts",
    ]) {
      expect(isDocsOnly(["docs/DECISIONS.md", f], codeRefs), f).toBe(false);
    }
  });

  it("treats a docs/ file that the app imports (design tokens) as code", () => {
    expect(isDocsOnly(["docs/design/tokens.css"], codeRefs)).toBe(false);
    expect(isDocsOnly(["docs/design/other.css"], codeRefs)).toBe(false);
  });

  it("runs everything when the changed-file list is empty or unknown", () => {
    expect(isDocsOnly([], codeRefs)).toBe(false);
    expect(isDocsOnly(null, codeRefs)).toBe(false);
  });

  it("lets the merged ladder pass with e2e and mutation skipped only for a docs-only change", () => {
    const core = { fingerprint: "f", bp: "", rungs: [{ name: "unit", applicable: true, testsRun: 5, failed: 0 }] };
    const r = mergeLadder({ core, external: null, docsOnly: true, passingBps: ["BP-01b"] });
    expect(r.failed).toBe(0);
    expect(r.rungs.find((x: { name: string }) => x.name === "mutation")).toMatchObject({ applicable: false, skipped: "docs-only" });
    expect(mergeLadder({ core, external: null, docsOnly: false, passingBps: ["BP-01b"] }).failed).toBeGreaterThan(0);
  });
});

describe("main-branch CI is never cancelled mid-run (audit #2)", () => {
  it("cancels in-progress runs only off main", () => {
    const ci = readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
    expect(ci).toMatch(/cancel-in-progress: \$\{\{ github\.ref != 'refs\/heads\/main' \}\}/);
  });
});

describe("changed-file list cannot hide a code change (reviewer finding, D186)", () => {
  it("lists both sides of a rename, so moving src/ code into docs/*.md is not docs-only", () => {
    const repo = makeTempRepo({ "src/x.ts": "export const x = 1;\n".repeat(20), "docs/README.md": "# docs\n" });
    try {
      repo.git("add", "-A");
      repo.git("commit", "-q", "-m", "one");
      repo.git("mv", "src/x.ts", "docs/x.md");
      repo.git("commit", "-q", "-m", "two");
      const files = changedFiles({ root: repo.dir, base: "HEAD~1" });
      expect(files).toEqual(expect.arrayContaining(["src/x.ts", "docs/x.md"]));
      expect(isDocsOnly(files)).toBe(false);
      expect(changedFiles({ root: repo.dir, base: "0000000000000000000000000000000000000000" })).toBeNull();
      expect(changedFiles({ root: repo.dir, base: "no-such-ref" })).toBeNull();
    } finally {
      repo.cleanup();
    }
  });
});

describe("mutation shards: incremental on PRs, full on main (Alicia's item A)", () => {
  const conf = {
    $schema: "x",
    comment: "c",
    testRunner: "vitest",
    coverageAnalysis: "perTest",
    thresholds: { break: 80, high: 95, low: 85 },
    mutate: ["src/a.ts", "src/b.ts"],
  };

  it("keeps the project config, mutates only the shard's files and leaves the break to the merged gate", () => {
    const c = shardStrykerConfig({ conf, assigned: ["src/a.ts"], index: 2, mode: "full", reportFile: ".verify/parts/r.json" });
    expect(c).toMatchObject({ testRunner: "vitest", coverageAnalysis: "perTest", mutate: ["src/a.ts"] });
    expect(c.thresholds).toEqual({ break: null, high: 95, low: 85 });
    expect(c.incremental).toBe(false);
    expect(c.force).toBe(false);
    expect(c).not.toHaveProperty("$schema");
  });

  it("PR runs reuse the shard's cached main report; main runs every mutant and rewrites it", () => {
    const pr = shardStrykerConfig({ conf, assigned: ["src/a.ts"], index: 3, mode: "incremental", reportFile: "r.json" });
    expect(pr).toMatchObject({ incremental: true, force: false, incrementalFile: "reports/stryker-incremental-shard-3.json" });
    const main = shardStrykerConfig({ conf, assigned: ["src/a.ts"], index: 3, mode: "full-save", reportFile: "r.json" });
    expect(main).toMatchObject({ incremental: true, force: true, incrementalFile: "reports/stryker-incremental-shard-3.json" });
  });

  it("main always gets the full run, PRs the incremental one; anything unknown is full", () => {
    const mutate = ["src/lib/jobs/queue.ts"];
    expect(strykerMode({ eventName: "workflow_dispatch", ref: "refs/heads/main" })).toBe("full-save"); // D202: mutation runs only by hand on main
    expect(strykerMode({ eventName: "push", ref: "refs/heads/main" })).toBe("full");
    expect(
      strykerMode({ eventName: "pull_request", ref: "refs/pull/20/merge", changed: ["src/lib/jobs/queue.ts", "tests/unit/queue.test.ts", "docs/DECISIONS.md"], mutate }),
    ).toBe("incremental");
    expect(strykerMode({ eventName: "pull_request", ref: "refs/pull/20/merge", changed: null, mutate })).toBe("full");
    expect(strykerMode({ eventName: "push", ref: "refs/heads/bp-04a" })).toBe("full");
    expect(strykerMode({})).toBe("full");
  });

  it("a PR that changes anything Stryker cannot see in its incremental check runs every mutant", () => {
    // Stryker reuses a result only when neither the mutated file nor the covering test file
    // changed; helpers, configs, the lockfile and non-mutated src are invisible to it.
    const mutate = ["src/lib/jobs/queue.ts"];
    for (const f of [
      "tests/support/helpers.ts",
      "vitest.config.ts",
      "stryker.conf.json",
      "package.json",
      "pnpm-lock.yaml",
      "src/lib/jobs/clock.ts",
      "tooling/ci-shards.mjs",
      "docs/design/tokens.css",
    ]) {
      expect(strykerMode({ eventName: "pull_request", ref: "refs/pull/1/merge", changed: ["src/lib/jobs/queue.ts", f], mutate }), f).toBe("full");
    }
  });
});

describe("CI caches (Alicia's item A)", () => {
  const ci = readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");

  it("caches the pnpm store on the lockfile and Playwright browsers on the Playwright version", () => {
    expect(ci).toMatch(/hashFiles\('pnpm-lock\.yaml'\)/);
    expect(ci).toMatch(/ms-playwright/);
    expect(ci).toMatch(/PLAYWRIGHT_VERSION/);
  });

  it("saves the mutation incremental report only from a green full run on main", () => {
    const save = /- name: [^\n]*\n {8}if: \$\{\{ success\(\) && github\.ref == 'refs\/heads\/main' && github\.event_name == 'workflow_dispatch' \}\}\n {8}uses: actions\/cache\/save@([0-9a-f]{40})[^\n]*\n {8}with:\n {10}path: ([^\n]+)\n {10}key: stryker-incremental-\$\{\{ github\.sha \}\}\n/.exec(ci);
    expect(save, "save step: manual run on main, green run").not.toBeNull();
    const restore = /uses: actions\/cache\/restore@([0-9a-f]{40})[^\n]*\n {8}with:\n {10}path: ([^\n]+)\n {10}key: stryker-incremental-[^\n]+\n {10}restore-keys: stryker-incremental-\n/.exec(ci);
    expect(restore, "restore step").not.toBeNull();
    expect(restore![2]).toBe(save![2]);
    expect(save![2]).toBe("reports/stryker-incremental-shard-*.json");
    const cacheShas = new Set([...ci.matchAll(/actions\/cache(?:\/save|\/restore)?@([0-9a-f]{40})/g)].map((m) => m[1]));
    expect(cacheShas.size).toBe(1);
    // The save lives in the verify gate (needs every shard), never in a shard job.
    const verifyJob = ci.slice(ci.indexOf("\n  verify:\n"));
    expect(verifyJob).toMatch(/actions\/cache\/save@/);
  });
});

describe("PR scope: test only what changed on PRs, everything on main, mutation by hand (D201, D202)", () => {
  const mutate = ["src/lib/send/gate.ts", "src/lib/optout/suppress.ts"];
  const mutateGlobs = ["src/lib/send/gate.ts", "src/lib/optout/**/*.ts"];
  const tier1Specs = ["tests/e2e/bp-03e-sending.spec.ts"];
  const pr = (changed: string[] | null, extra: Record<string, unknown> = {}) =>
    prScope({ eventName: "pull_request", changed: changed as string[], mutate, mutateGlobs, tier1Specs, ...extra });

  it("runs everything on a push to main and on a manual run; only a manual run mutates", () => {
    expect(prScope({ eventName: "push", changed: ["src/app/page.tsx"], mutate, mutateGlobs })).toEqual({ scoped: false, skipMutation: true, vitestChanged: false, e2eFiles: null });
    expect(prScope({ eventName: "workflow_dispatch", changed: null as unknown as string[] })).toEqual({ scoped: false, skipMutation: false, vitestChanged: false, e2eFiles: null });
  });

  it("an unknown or empty change list on a PR runs everything except mutation", () => {
    expect(pr(null)).toEqual({ scoped: false, skipMutation: true, vitestChanged: false, e2eFiles: null });
    expect(pr([]).scoped).toBe(false);
  });

  it("scopes an ordinary Tier 2 change: --changed unit tests, journey + changed specs, no mutation", () => {
    const r = pr(["src/app/inbox/page.tsx", "tests/e2e/bp-09b-help.spec.ts", "tests/unit/x.test.ts"]);
    expect(r).toEqual({ scoped: true, skipMutation: true, vitestChanged: true, e2eFiles: ["tests/e2e/journey/", "tests/e2e/bp-09b-help.spec.ts"] });
  });

  it("a broad change (Tier 1 file, Tier 1 test folder, shared helper, CI, tooling, config) runs every vitest suite and the Tier 1 control specs, still no mutation", () => {
    for (const f of ["src/lib/send/gate.ts", "tests/acceptance/a.test.ts", "tests/bugs/EM-03.test.ts", "tests/contracts/registry.json", "tests/support/helpers.ts", "tests/e2e/helper.ts", ".github/workflows/ci.yml", "tooling/verify.mjs", "package.json", "pnpm-lock.yaml", "playwright.config.ts", "stryker.conf.json", ".npmrc", "types/x.d.ts", "tests/ci-exclusions.json"]) {
      const r = pr(["src/app/x.tsx", f]);
      expect(r.scoped, f).toBe(true);
      expect(r.vitestChanged, f).toBe(false);
      expect(r.skipMutation, f).toBe(true);
      expect(r.e2eFiles, f).toContain("tests/e2e/bp-03e-sending.spec.ts");
    }
  });

  it("an unknown mutate set or a deleted mutate-set file counts as a Tier 1 change", () => {
    expect(prScope({ eventName: "pull_request", changed: ["src/app/x.tsx"], mutate: [], mutateGlobs: [], tier1Specs }).vitestChanged).toBe(false);
    expect(pr(["src/lib/optout/removed-file.ts"]).vitestChanged).toBe(false); // deleted: matches the glob only
  });

  it("leaves a docs-only change to the docs-only path", () => {
    expect(pr(["docs/STATUS.md"]).scoped).toBe(false);
  });

  it("never runs an excluded spec (needs an unmerged provider, or quarantined)", () => {
    const r = pr(["tests/e2e/bp-09b-help.spec.ts", "src/lib/send/gate.ts"], { excluded: ["tests/e2e/bp-09b-help.spec.ts", "tests/e2e/bp-03e-sending.spec.ts"] });
    expect(r.e2eFiles).toEqual(["tests/e2e/journey/"]);
  });

  it("lets the merged ladder pass with mutation skipped only when asked, and still fails an e2e that ran 0 tests", () => {
    const core = { mode: "full", bp: "", fingerprint: "abc", rungs: [{ name: "unit", applicable: true, testsRun: 0, failed: 0, scoped: true }] };
    const ok = mergeLadder({ core, external: { e2e: { testsRun: 12, failed: 0 } }, passingBps: ["BP-01b"], skipMutation: true });
    expect(ok.failed).toBe(0);
    expect(ok.rungs.find((r: { name: string }) => r.name === "mutation")?.skipped).toBe("manual-dispatch-only");
    const noE2e = mergeLadder({ core, external: { e2e: { testsRun: 0, failed: 0 } }, passingBps: ["BP-01b"], skipMutation: true });
    expect(noE2e.failed).toBeGreaterThan(0);
    const notSkipped = mergeLadder({ core, external: { e2e: { testsRun: 12, failed: 0 } }, passingBps: ["BP-01b"] });
    expect(notSkipped.failed).toBeGreaterThan(0);
  });

  it("an unscoped vitest rung that ran 0 tests still fails on main", () => {
    const core = { mode: "full", bp: "", fingerprint: "abc", rungs: [{ name: "bugs", applicable: true, testsRun: 0, failed: 0 }] };
    const r = mergeLadder({ core, external: { e2e: { testsRun: 12, failed: 0 }, mutation: { testsRun: 5, failed: 0 } }, passingBps: ["BP-00a"] });
    expect(r.inactive_rungs_after_activation).toContain("bugs");
    expect(r.failed).toBeGreaterThan(0);
  });
});

describe("CI exclusions and the manual mutation run (D202)", () => {
  const ex = (o: Partial<{ needsProvider: { file: string; provider: string }[]; quarantine: { file: string; issue: number }[] }>) => ({ needsProvider: [], quarantine: [], ...o });
  const t = { file: "tests/unit/needs-04a.test.ts", provider: "BP-04a" };

  it("a needs-provider test runs on a PR and on main once its provider is passing (D239)", () => {
    // D239: PRs follow main's rule, so a PR is never greener than main will be.
    expect(excludedFiles({ exclusions: ex({ needsProvider: [t] }), mode: "pr", passingBps: ["BP-04a"] })).toEqual([]);
    expect(excludedFiles({ exclusions: ex({ needsProvider: [t] }), mode: "pr", passingBps: [] })).toEqual([t.file]);
    expect(excludedFiles({ exclusions: ex({ needsProvider: [t] }), mode: "main", passingBps: [] })).toEqual([t.file]);
    expect(excludedFiles({ exclusions: ex({ needsProvider: [t] }), mode: "main", passingBps: ["BP-04a"] })).toEqual([]);
  });

  it("a quarantined test is left out of every run, but a Tier 1 test or one without an issue number is refused", () => {
    expect(excludedFiles({ exclusions: ex({ quarantine: [{ file: "tests/unit/flaky.test.ts", issue: 7 }] }), mode: "main" })).toEqual(["tests/unit/flaky.test.ts"]);
    expect(checkExclusions(ex({ quarantine: [{ file: "tests/unit/flaky.test.ts", issue: 7 }] }))).toEqual([]);
    expect(checkExclusions(ex({ quarantine: [{ file: "tests/bugs/EM-03.test.ts", issue: 7 }] })).join()).toMatch(/Tier 1/);
    expect(checkExclusions(ex({ quarantine: [{ file: "tests/unit/flaky.test.ts", issue: 0 }] })).join()).toMatch(/issue/);
    expect(checkExclusions(ex({ needsProvider: [{ file: "tests/unit/x.test.ts", provider: "later" }] })).join()).toMatch(/provider/);
  });

  it("a Tier 1 control spec (@ctl) or a ./-prefixed Tier 1 path is never quarantined, and the quarantine is ignored at run time", () => {
    const q = (file: string) => ex({ quarantine: [{ file, issue: 7 }] });
    for (const f of ["tests/e2e/bp-03e-sending.spec.ts", "./tests/bugs/EM-03.test.ts"]) {
      expect(checkExclusions(q(f), ROOT).join(), f).toMatch(/Tier 1/);
      expect(excludedFiles({ exclusions: q(f), mode: "main", root: ROOT }), f).toEqual([]);
    }
  });

  it("the committed manifest is valid", () => {
    expect(checkExclusions(readExclusions(ROOT))).toEqual([]);
  });

  it("the workflow runs mutation only for a manual run on main and keeps the required check names", () => {
    const ci = readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
    expect(ci).toMatch(/^ {2}workflow_dispatch:/m);
    const job = ci.split(/^ {2}(?=[a-z0-9-]+:\n)/m).find((j) => j.startsWith("mutation-shard:\n"))!;
    // D231: other runs get one empty leg (shard 0) whose every step but a note is skipped, so no
    // job up deploy's needs chain is skipped; only a manual run gets the 8 mutating legs.
    expect(job).toMatch(/shard: \$\{\{ fromJSON\(github\.event_name == 'workflow_dispatch' && '\[1, 2, 3, 4, 5, 6, 7, 8\]' \|\| '\[0\]'\) \}\}/);
    const steps = job.split(/^ {6}- /m).slice(1);
    for (const st of steps) {
      if (st.includes("No mutation on this run")) expect(st).toMatch(/if: matrix\.shard == 0\n/);
      else expect(st, st.split("\n")[0]).toMatch(/if: (\$\{\{ )?matrix\.shard != 0( && |\n)/);
    }
    expect(ci).toMatch(/name: verify\n/);
    expect(ci).toMatch(/E2E_SHARDS: 4\n/); // D237, D239
  });
});

describe("production deploy is paused until the final check (D202)", () => {
  it("production needs the switch file to say enabled; staging does not", () => {
    const flag = JSON.parse(readFileSync(path.join(ROOT, "tooling", "ops", "production-deploy.json"), "utf8"));
    expect(typeof flag.enabled).toBe("boolean");
    const wf = readFileSync(path.join(ROOT, ".github", "workflows", "deploy.yml"), "utf8");
    const jobs = wf.split(/^ {2}(?=[a-z0-9-]+:\n)/m);
    const prod = jobs.find((j) => j.startsWith("production:\n"))!;
    expect(prod).toMatch(/needs: \[staging, production-flag\]/);
    expect(prod).toMatch(/if: \$\{\{ needs\.production-flag\.outputs\.enabled == 'true' \}\}/);
    const staging = jobs.find((j) => j.startsWith("staging:\n"))!;
    expect(staging).not.toMatch(/production-flag/);
  });
});
