// D186: CI shards for the two slowest rungs of the BR-4 ladder, without weakening them.
//
// The ladder itself is unchanged (`pnpm verify:full` locally still runs every rung in one
// process). In CI the workflow runs, in parallel:
//   - ladder:            `node tooling/verify.mjs full --except e2e,mutation --out .verify/parts/core.json`
//   - e2e-shard:         `node tooling/ci-shards.mjs e2e-shard <browser> <i>/<n>`   (3 engines x n)
//   - mutation-shard:    `node tooling/ci-shards.mjs mutation-shard <i>/<n>`
// and then the gates that carry the 4 required check names:
//   - e2e (<browser>):   `node tooling/ci-shards.mjs e2e-gate <browser> <n> <dir>`
//   - verify:            `node tooling/ci-shards.mjs merge <e2eShards> <mutationShards> <dir>`
// The gates recompute what "complete" means themselves (the Playwright test list, the
// Stryker mutate file set) and never trust a shard to say it covered everything. The
// mutation break (stryker.conf.json thresholds.break, 80) is applied to the merged score.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, statSync, globSync, readdirSync } from "node:fs";
import path from "node:path";

import { checkInactiveRungs, fingerprint, ladder, readPassingBps, partialOutPath } from "./verify.mjs";

export { partialOutPath };

const ROOT = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const rel = (...p) => path.join(ROOT, ...p);
const BROWSERS = ["chromium", "firefox", "webkit"];
const SHARDED = ["e2e", "mutation"];

// ---- pure logic (unit-tested in tests/unit/ci-shards.test.ts) ---------------

/** Split files into n shards, balanced by size (largest first), deterministic. */
export function partitionFiles(files, n) {
  if (!Number.isInteger(n) || n < 1) throw new Error(`shard count must be an integer >= 1, got ${n}`);
  const sorted = [...files].sort((a, b) => b.size - a.size || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const shards = Array.from({ length: n }, () => ({ size: 0, files: [] }));
  for (const f of sorted) {
    let best = 0;
    for (let i = 1; i < n; i++) if (shards[i].size < shards[best].size) best = i;
    shards[best].size += f.size;
    shards[best].files.push(f.path);
  }
  return shards.map((s) => s.files.sort());
}

const DETECTED = new Set(["Killed", "Timeout"]);
const UNDETECTED = new Set(["Survived", "NoCoverage"]);

/** Stryker's mutation score over one or more mutation.json reports (mutation-testing-metrics). */
export function mutationCounts(reports) {
  let total = 0;
  let detected = 0;
  let undetected = 0;
  for (const r of reports) {
    for (const f of Object.values(r?.files || {})) {
      for (const m of f.mutants || []) {
        total++;
        if (DETECTED.has(m.status)) detected++;
        else if (UNDETECTED.has(m.status)) undetected++;
      }
    }
  }
  const valid = detected + undetected;
  return { total, detected, undetected, valid, score: valid > 0 ? (detected / valid) * 100 : NaN };
}

/**
 * Merge mutation shards. Fails unless the shards' assigned files are exactly the full
 * mutate set (no file missing, none twice), every shard finished with a report that holds
 * only its own files, and the merged score is at or above the break threshold.
 */
export function mergeMutation({ allFiles, shards, breakAt }) {
  const problems = [];
  const seen = new Map();
  for (const s of shards) {
    for (const f of s.assigned || []) {
      if (seen.has(f)) problems.push(`${f} assigned to shards ${seen.get(f)} and ${s.index}`);
      else seen.set(f, s.index);
    }
    if (s.exitCode !== 0) problems.push(`mutation shard ${s.index} exited ${s.exitCode}`);
    if (!s.report) {
      problems.push(`mutation shard ${s.index} has no report`);
      continue;
    }
    const own = new Set(s.assigned || []);
    for (const f of Object.keys(s.report.files || {})) {
      if (!own.has(f)) problems.push(`mutation shard ${s.index} reported ${f}, which it was not assigned`);
    }
  }
  for (const f of allFiles) if (!seen.has(f)) problems.push(`${f} is in the mutate scope but no shard ran it`);
  for (const f of seen.keys()) if (!allFiles.includes(f)) problems.push(`${f} was run but is not in the mutate scope`);

  const c = mutationCounts(shards.map((s) => s.report).filter(Boolean));
  // Stryker: `score < break` fails; a NaN score (no valid mutants) does not by itself.
  if (c.score < breakAt) problems.push(`merged mutation score ${c.score.toFixed(2)}% is below the break threshold ${breakAt}%`);
  const summary = `mutation: ${c.total} mutants, ${c.detected} detected / ${c.valid} valid = ${Number.isNaN(c.score) ? "n/a" : c.score.toFixed(2) + "%"} (break ${breakAt}%) over ${shards.length} shard(s)`;
  return { testsRun: c.total, failed: problems.length ? 1 : 0, score: c.score, detail: [summary, ...problems].join("\n") };
}

/**
 * Gate one engine. Every shard 1..shardCount must be present, exit 0, have no global
 * errors, no unexpected and no flaky tests (flaky = failing, Definition of done), and the
 * shards together must have run exactly the tests Playwright lists for that engine.
 */
export function gateE2e({ browser, expectedTotal, shardCount, shards }) {
  const problems = [];
  if (!(expectedTotal > 0)) problems.push(`${browser}: Playwright lists 0 tests, but the e2e rung is active`);
  const byIndex = new Map(shards.map((s) => [s.index, s]));
  let ran = 0;
  let accounted = 0;
  for (let i = 1; i <= shardCount; i++) {
    const s = byIndex.get(i);
    if (!s) {
      problems.push(`${browser}: shard ${i}/${shardCount} has no result`);
      continue;
    }
    const st = s.stats || {};
    const expected = st.expected ?? 0;
    const unexpected = st.unexpected ?? 0;
    const flaky = st.flaky ?? 0;
    const skipped = st.skipped ?? 0;
    ran += expected + unexpected + flaky;
    accounted += expected + unexpected + flaky + skipped;
    if (s.exitCode !== 0) problems.push(`${browser}: shard ${i} exited ${s.exitCode}`);
    if (unexpected) problems.push(`${browser}: shard ${i} has ${unexpected} failing test(s)`);
    if (flaky) problems.push(`${browser}: shard ${i} has ${flaky} flaky test(s) (flaky counts as failing)`);
    if ((s.errors || []).length) problems.push(`${browser}: shard ${i} global error: ${s.errors.map((e) => e.message).join("; ")}`);
  }
  for (const s of shards) if (s.index < 1 || s.index > shardCount) problems.push(`${browser}: unexpected shard index ${s.index}`);
  if (accounted !== expectedTotal) problems.push(`${browser}: shards ran ${accounted} tests, Playwright lists ${expectedTotal}`);
  const summary = `e2e ${browser}: ${ran} run of ${expectedTotal} listed over ${shardCount} shard(s)`;
  return { testsRun: ran, failed: problems.length ? 1 : 0, detail: [summary, ...problems].join("\n") };
}

// Audit #2 (Alicia): a change that touches no code skips the heavy shards. A file counts
// as docs only if it is under prompts/, under docs/ (except a file the app imports, such
// as docs/design/tokens.css, or any non-.md file in docs/design/), or a .md file outside
// the code, test, tooling, CI and hook folders. Anything else (including every root
// config file) runs everything; so does an empty or unknown change list.
const CODE_DIRS = ["src/", "tests/", "tooling/", ".github/", ".claude/"];
export function isDocsOnly(files, codeRefs = new Set()) {
  if (!Array.isArray(files) || files.length === 0) return false;
  return files.every((f) => {
    if (codeRefs.has(f)) return false;
    if (f.startsWith("prompts/")) return true;
    if (f.startsWith("docs/")) return !(f.startsWith("docs/design/") && !f.endsWith(".md"));
    return f.endsWith(".md") && !CODE_DIRS.some((d) => f.startsWith(d));
  });
}

/** Rebuild the full ladder result from the core part plus the sharded rungs. */
export function mergeLadder({ core, external, passingBps, docsOnly = false }) {
  const order = ladder("full").map((r) => r.name);
  const rungs = [];
  let coreFailed = 0;
  if (!core || !Array.isArray(core.rungs)) {
    coreFailed = 1;
  } else {
    for (const r of core.rungs) if (!SHARDED.includes(r.name)) rungs.push(r);
    for (const r of rungs) coreFailed += r.failed || 0;
  }
  for (const name of SHARDED) {
    if (docsOnly) {
      rungs.push({ name, applicable: false, testsRun: 0, failed: 0, seconds: 0, skipped: "docs-only" });
      continue;
    }
    const x = external?.[name];
    rungs.push({ name, applicable: true, testsRun: x?.testsRun ?? 0, failed: x ? x.failed || 0 : 1, seconds: x?.seconds ?? 0, sharded: true });
  }
  rungs.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
  const inactive = checkInactiveRungs(rungs.filter((r) => r.skipped !== "docs-only"), passingBps);
  const failed = coreFailed + rungs.filter((r) => SHARDED.includes(r.name)).reduce((a, r) => a + (r.failed || 0), 0) + inactive.length;
  const summary = rungs
    .map((r) => `${r.name}:${r.applicable === false ? "n/a" : r.failed ? `FAIL(${r.failed})` : `ok(${r.testsRun})`}`)
    .join(", ");
  return {
    mode: "full",
    sharded: true,
    docsOnly,
    bp: core?.bp ?? "",
    fingerprint: core?.fingerprint ?? "",
    failed,
    summary: core ? summary : `core ladder part missing; ${summary}`,
    inactive_rungs_after_activation: inactive,
    rungs,
    totalSeconds: rungs.reduce((a, r) => a + (r.seconds || 0), 0),
    generatedAt: new Date().toISOString(),
  };
}

// ---- executors --------------------------------------------------------------

function sh(cmd, args, env = {}) {
  return spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
}
function shLive(cmd, args, env = {}) {
  return spawnSync(cmd, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: "inherit" });
}
function readJson(p) {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}
function parseShard(arg) {
  const m = /^(\d+)\/(\d+)$/.exec(arg || "");
  if (!m || +m[1] < 1 || +m[1] > +m[2]) throw new Error(`shard must look like i/n, got ${arg}`);
  return { index: +m[1], count: +m[2] };
}
function checkBrowser(b) {
  if (!BROWSERS.includes(b)) throw new Error(`browser must be one of ${BROWSERS.join(", ")}, got ${b}`);
  return b;
}

/** docs/ paths the app or its config import (so a change to them is a code change). */
export function codeReferencedDocs() {
  const refs = new Set();
  const files = [...globSync("src/**/*.{ts,tsx,mts,mjs,js,css}", { cwd: ROOT }), ...globSync("*.{ts,mts,mjs,js}", { cwd: ROOT })];
  for (const f of files) {
    const text = readFileSync(rel(f), "utf8");
    for (const m of text.matchAll(/(?:^|[^A-Za-z0-9_])(docs\/[A-Za-z0-9_.\/-]+\.[A-Za-z0-9]+)/g)) refs.add(m[1]);
  }
  return refs;
}

/** Files changed by this push / PR, or null when unknown (then everything runs). */
// --no-renames: a rename lists both its old and new path (otherwise moving src/x.ts to
// docs/x.md would show only docs/x.md); -z: raw, unquoted paths.
export function changedFiles({ root = ROOT, base = process.env.CI_DIFF_BASE } = {}) {
  if (!base || /^0+$/.test(base)) return null;
  const r = spawnSync("git", ["-C", root, "diff", "--name-only", "--no-renames", "-z", base, "HEAD"], { encoding: "utf8" });
  if (r.status !== 0) return null;
  return r.stdout.split("\0").filter(Boolean);
}

export function docsOnlyChange() {
  const files = changedFiles();
  const docsOnly = isDocsOnly(files, codeReferencedDocs());
  return { files, docsOnly };
}

/** The Stryker mutate set, expanded to files the same way for shards and the gate. */
export function mutateFiles() {
  const conf = JSON.parse(readFileSync(rel("stryker.conf.json"), "utf8"));
  const files = new Set();
  for (const g of conf.mutate) {
    if (g.startsWith("!")) throw new Error(`negated mutate globs are not supported by the CI shards: ${g}`);
    for (const f of globSync(g, { cwd: ROOT })) if (statSync(rel(f)).isFile()) files.add(f.split(path.sep).join("/"));
  }
  return { conf, files: [...files].sort() };
}

function playwrightListCount(browser) {
  const r = sh("pnpm", ["exec", "playwright", "test", "--list", `--project=${browser}`, "--reporter=json"]);
  const j = (() => {
    try {
      return JSON.parse(r.stdout);
    } catch {
      return null;
    }
  })();
  if (!j) throw new Error(`could not list ${browser} tests:\n${(r.stdout + r.stderr).slice(-1500)}`);
  let n = 0;
  const walk = (suite) => {
    for (const spec of suite.specs || []) n += (spec.tests || []).length;
    for (const s of suite.suites || []) walk(s);
  };
  for (const s of j.suites || []) walk(s);
  return n;
}

function e2eShard(browser, shardArg) {
  checkBrowser(browser);
  const { index, count } = parseShard(shardArg);
  const dir = rel(".verify", "parts");
  mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `playwright-${browser}-${index}.json`);
  const t0 = Date.now();
  const r = shLive("pnpm", ["exec", "playwright", "test", `--project=${browser}`, `--shard=${index}/${count}`, "--reporter=list,json"], {
    PLAYWRIGHT_JSON_OUTPUT_NAME: out,
    PLAYWRIGHT_JSON_OUTPUT_FILE: out,
  });
  const j = readJson(out);
  const summary = { browser, index, count, exitCode: r.status ?? 1, stats: j?.stats ?? null, errors: j ? j.errors || [] : [{ message: "no Playwright JSON report" }], seconds: Math.round((Date.now() - t0) / 1000) };
  writeFileSync(path.join(dir, `e2e-${browser}-${index}.json`), JSON.stringify(summary, null, 2));
  process.exit(summary.exitCode);
}

function loadE2eShards(dir, browser) {
  const shards = [];
  for (const f of readdirSync(dir, { recursive: true })) {
    const base = path.basename(String(f));
    if (!new RegExp(`^e2e-${browser}-\\d+\\.json$`).test(base)) continue;
    const s = readJson(path.join(dir, String(f)));
    if (s && s.browser === browser) shards.push(s);
  }
  return shards;
}

function e2eGate(browser, count, dir) {
  checkBrowser(browser);
  if (docsOnlyChange().docsOnly) {
    console.log(`e2e ${browser}: docs-only change (every changed file is docs/prompts/markdown), e2e not needed (D186)`);
    process.exit(0);
  }
  const r = gateE2e({ browser, expectedTotal: playwrightListCount(browser), shardCount: +count, shards: loadE2eShards(dir, browser) });
  console.log(r.detail);
  process.exit(r.failed ? 1 : 0);
}

/**
 * Item A (Alicia): PR runs are incremental against the shard's report from the last green
 * main run (restored from the Actions cache); every push to main runs every mutant again
 * (`force`) and rewrites that report. Anything else runs in full without a cache.
 */
export function strykerMode({ eventName, ref, changed = null, mutate = [] } = {}) {
  if (eventName === "push" && ref === "refs/heads/main") return "full-save";
  if (eventName !== "pull_request") return "full";
  // Stryker reuses a result only if neither the mutated file nor a covering test file
  // changed. Helpers, configs, the lockfile and non-mutated src are invisible to that
  // check, so a PR touching any of them (or an unknown change list) runs every mutant.
  if (!Array.isArray(changed)) return "full";
  const mutated = new Set(mutate);
  const visible = (f) => mutated.has(f) || /^tests\/.+\.test\.m?ts$/.test(f) || isDocsOnly([f]);
  return changed.every(visible) ? "incremental" : "full";
}

/** Same config, only this shard's files; the break is applied by the gate to the merged score. */
export function shardStrykerConfig({ conf, assigned, index, mode, reportFile }) {
  const { $schema: _schema, comment: _comment, ...base } = conf;
  void _schema;
  void _comment;
  return {
    ...base,
    mutate: assigned,
    thresholds: { ...conf.thresholds, break: null },
    reporters: ["json", "clear-text", "progress"],
    jsonReporter: { fileName: reportFile },
    tempDirName: `.stryker-tmp-${index}`,
    incremental: mode !== "full",
    force: mode === "full-save",
    incrementalFile: `reports/stryker-incremental-shard-${index}.json`,
  };
}

function mutationShard(shardArg) {
  const { index, count } = parseShard(shardArg);
  const { conf, files } = mutateFiles();
  const assigned = partitionFiles(files.map((f) => ({ path: f, size: statSync(rel(f)).size })), count)[index - 1];
  const dir = rel(".verify", "parts");
  mkdirSync(dir, { recursive: true });
  const reportPath = path.join(dir, `mutation-report-${index}.json`);
  const t0 = Date.now();
  let exitCode = 0;
  let mode = "none";
  if (assigned.length) {
    mode = strykerMode({ eventName: process.env.GITHUB_EVENT_NAME, ref: process.env.GITHUB_REF, changed: changedFiles(), mutate: files });
    console.log(`mutation shard ${index}/${count}: ${mode} run of ${assigned.join(", ")}`);
    const shardConf = shardStrykerConfig({ conf, assigned, index, mode, reportFile: path.relative(ROOT, reportPath) });
    const confPath = path.join(dir, `stryker-shard-${index}.conf.json`);
    writeFileSync(confPath, JSON.stringify(shardConf, null, 2));
    exitCode = shLive("pnpm", ["exec", "stryker", "run", path.relative(ROOT, confPath)]).status ?? 1;
  } else {
    writeFileSync(reportPath, JSON.stringify({ files: {} }));
  }
  writeFileSync(
    path.join(dir, `mutation-${index}.json`),
    JSON.stringify({ index, count, assigned, mode, exitCode, seconds: Math.round((Date.now() - t0) / 1000) }, null, 2),
  );
  process.exit(exitCode);
}

function findFiles(dir, re) {
  return readdirSync(dir, { recursive: true }).map(String).filter((f) => re.test(path.basename(f))).map((f) => path.join(dir, f));
}

function merge(e2eCount, mutationCount, dir) {
  // Only the CI verify job assembles result.json from parts; locally, run `pnpm verify:full`.
  if (!process.env.CI) {
    console.error("ci-shards merge runs only in CI (CI is unset); run `pnpm verify:full` locally");
    process.exit(2);
  }
  const passingBps = readPassingBps();
  const coreFile = findFiles(dir, /^core\.json$/)[0];
  const core = coreFile ? readJson(coreFile) : null;
  const scope = docsOnlyChange();
  if (scope.docsOnly) {
    console.log(`docs-only change (${scope.files.length} file(s)); e2e and mutation shards not needed (D186). The ladder ran in full.`);
    const result = mergeLadder({ core, external: null, passingBps, docsOnly: true });
    return finish(result, core, []);
  }

  // e2e: every engine gated again here, so `verify` alone also proves all three ran.
  let e2eRun = 0;
  let e2eFailed = 0;
  let e2eSeconds = 0;
  const details = [];
  for (const b of BROWSERS) {
    const shards = loadE2eShards(dir, b);
    const g = gateE2e({ browser: b, expectedTotal: playwrightListCount(b), shardCount: +e2eCount, shards });
    e2eRun += g.testsRun;
    e2eFailed += g.failed;
    e2eSeconds = Math.max(e2eSeconds, ...shards.map((s) => s.seconds || 0));
    details.push(g.detail);
  }

  // mutation: recompute the full file set; load each shard's manifest + report.
  const { conf, files } = mutateFiles();
  const shards = [];
  for (let i = 1; i <= +mutationCount; i++) {
    const man = findFiles(dir, new RegExp(`^mutation-${i}\\.json$`)).map(readJson)[0];
    const rep = findFiles(dir, new RegExp(`^mutation-report-${i}\\.json$`)).map(readJson)[0] ?? null;
    shards.push(man ? { index: i, assigned: man.assigned, exitCode: man.exitCode, report: rep, seconds: man.seconds } : { index: i, assigned: [], exitCode: 1, report: null });
  }
  const m = mergeMutation({ allFiles: files, shards, breakAt: conf.thresholds.break });
  details.push(m.detail);

  const result = mergeLadder({
    core,
    external: {
      e2e: { testsRun: e2eRun, failed: e2eFailed ? 1 : 0, seconds: e2eSeconds },
      mutation: { testsRun: m.testsRun, failed: m.failed, seconds: Math.max(0, ...shards.map((s) => s.seconds || 0)) },
    },
    passingBps,
  });
  return finish(result, core, details);
}

function finish(result, core, details) {
  // The parts must all describe this exact checkout.
  const fp = fingerprint();
  if (core && core.fingerprint !== fp) {
    result.failed += 1;
    details.push(`core ladder fingerprint ${core.fingerprint} does not match this checkout ${fp}`);
  }
  mkdirSync(rel(".verify"), { recursive: true });
  writeFileSync(rel(".verify", "result.json"), JSON.stringify(result, null, 2));
  console.log(details.join("\n"));
  console.log(`verify:full (sharded) — ${result.summary}`);
  if (result.failed) {
    if (!core) console.error("the core ladder part (.verify/parts/core.json) is missing");
    else for (const r of core.rungs) if (r.failed) console.error(`[${r.name}] failed in the ladder job`);
    if (result.inactive_rungs_after_activation.length) console.error(`inactive rungs after activation: ${result.inactive_rungs_after_activation.join(", ")}`);
    process.exit(1);
  }
  console.log("verify: all rungs green");
}

if (import.meta.main) {
  const [cmd, ...args] = process.argv.slice(2);
  switch (cmd) {
    case "e2e-shard": e2eShard(args[0], args[1]); break;
    case "e2e-gate": e2eGate(args[0], args[1], args[2] || rel(".verify", "parts")); break;
    case "mutation-shard": mutationShard(args[0]); break;
    case "merge": merge(args[0], args[1], args[2] || rel(".verify", "parts")); break;
    case "mutate-files": console.log(mutateFiles().files.join("\n")); break;
    case "scope": {
      // For $GITHUB_OUTPUT: docs_only=true|false, plus the changed files for the log.
      const { files, docsOnly } = docsOnlyChange();
      console.error(`changed files: ${files ? files.join(", ") || "(none)" : "(unknown)"}`);
      console.log(`docs_only=${docsOnly}`);
      break;
    }
    default:
      console.error("usage: ci-shards.mjs e2e-shard <browser> <i/n> | e2e-gate <browser> <n> [dir] | mutation-shard <i/n> | merge <e2eShards> <mutationShards> [dir]");
      process.exit(2);
  }
}
