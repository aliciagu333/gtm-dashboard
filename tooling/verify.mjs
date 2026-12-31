// The verification ladder (rail BR-4). `node tooling/verify.mjs fast|full` runs the
// ladder in order and writes .verify/result.json with the code fingerprint, the
// failed count, a summary, per-rung counts, and inactive_rungs_after_activation.
// The Stop hook reads that file; it never trusts a claim of "done" without it.
//
// Two-tier testing (D197, docs/TESTING_TIERS.md): every rung still runs, and no check is
// removed. Two rungs are scoped to the Tier 1 safety core (rungs.json "scope": "tier1"):
//   control-inventory  requires a registry row + an @ctl e2e only for Tier 1 controls
//                      (tooling/checks/control-inventory.mjs, registry tier1Patterns)
//   bugs               requires a test only for register rows whose Lane is tier1
//                      (scripts/bugs_for.py --check, through the bug-presence check)
// Both rungs keep running every test that exists, Tier 2 tests included, and the Tier 1
// mutation scope (tooling/mutation-scope.json) is unchanged.
import { excludedFiles, readExclusions, excludeMode } from "./ci-exclusions.mjs";
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import path from "node:path";

import { scanFocusedTests } from "./checks/focused-tests.mjs";
import { scanTrivialTests } from "./checks/trivial-tests.mjs";
import { scanTodoStubs } from "./checks/todo-stubs.mjs";
import { scanStrykerDisable } from "./checks/stryker-disable.mjs";
import { scanSecrets } from "./checks/secret-scan.mjs";
import { checkSpecTags } from "./checks/spec-tags.mjs";
import { scanDupExports } from "./checks/dup-exports.mjs";
import { scanSelfEmailRoutes } from "./checks/self-email-route.mjs";
import { checkExactPins, checkSingleLockfile, checkSupplyChainPolicy } from "./checks/supply-chain.mjs";
import { checkVerifyScriptsLock } from "./checks/verify-scripts-lock.mjs";
import { checkClaudeMd } from "./checks/claude-md.mjs";
import { lintWorkflowsDir } from "./checks/workflow-lint.mjs";
import { scanServerCode, scanHosts, scanBuiltSite } from "./checks/site.mjs";
import { checkBugTests, passingBpsFromBuildLog } from "./checks/bug-presence.mjs";
import { scanLinkedInSend } from "./checks/linkedin-send.mjs";
import { checkExtensionManifest } from "./checks/extension-manifest.mjs";

const ROOT = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const rel = (...p) => path.join(ROOT, ...p);

const COMMANDS = {
  checks: ["node tooling/checks/*"],
  lint: ["eslint .", "stylelint **/*.css"],
  typecheck: ["tsc --noEmit"],
  unit: ["vitest run tests/unit"],
  acceptance: ["vitest run tests/acceptance"],
  contracts: ["vitest run tests/contracts"],
  bugs: ["vitest run tests/bugs"],
  database: ["node tooling/run-db-tests.mjs"],
  e2e: ["playwright test"],
  "control-inventory": ["vitest run tests/e2e/control-inventory"],
  mutation: ["stryker run"],
  performance: ["vitest run tests/perf"],
  "founder-day": ["playwright test tests/e2e/founder-day"],
};

function loadRungs() {
  return JSON.parse(readFileSync(rel("tooling", "rungs.json"), "utf8")).rungs;
}

export function ladder(mode) {
  return loadRungs()
    .filter((r) => r.modes.includes(mode))
    .map((r) => ({ name: r.name, type: r.type, activatedBy: r.activatedBy, commands: COMMANDS[r.name] || [] }));
}

export function activeRungs(passingBps) {
  return loadRungs()
    .filter((r) => r.type === "test" && (!r.activatedBy || passingBps.includes(r.activatedBy)))
    .map((r) => ({ name: r.name, type: r.type, activatedBy: r.activatedBy }));
}

export function checkInactiveRungs(results, passingBps) {
  const byName = Object.fromEntries(loadRungs().map((r) => [r.name, r]));
  const inactive = [];
  for (const res of results) {
    const r = byName[res.name];
    if (!r || r.type !== "test") continue;
    const active = !r.activatedBy || passingBps.includes(r.activatedBy);
    if (!active) continue;
    if (res.scoped && res.applicable !== false) continue; // D201: a scoped unit run may select 0 tests
    if (res.applicable === false || (res.testsRun ?? 0) === 0) inactive.push(res.name);
  }
  return inactive;
}

// D204: the record a ladder run writes for one rung. It keeps "scoped", because CI's merge step
// (ci-shards.mjs) re-checks inactive rungs from the core part and a scoped PR run may select 0 tests.
export function rungRecord(r) {
  return { name: r.name, applicable: r.applicable, testsRun: r.testsRun, failed: r.failed, seconds: r.seconds, ...(r.scoped ? { scoped: true } : {}) };
}

// ---- executors -------------------------------------------------------------

const E2E_CLIENT_ID = "1-e2e.apps.googleusercontent.com";
function sh(cmd, args, env = {}) {
  return spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env } });
}

// D201/D202: on a scoped pull request CI sets CI_CHANGED_BASE and every vitest rung runs only the
// tests affected by the change (`vitest --changed`); main and everything else run all of them.
function runVitest(dir, tag) {
  const out = rel(".verify", `vitest-${tag}.json`);
  const scopedBase = process.env.CI_CHANGED_BASE;
  // D202: test files left out on purpose (needs an unmerged provider; quarantined flake).
  const skip = excludedFiles({ exclusions: readExclusions(ROOT), mode: excludeMode(), passingBps: readPassingBps(), root: ROOT });
  const args = ["exec", "vitest", "run", dir, ...(scopedBase ? ["--changed", scopedBase, "--passWithNoTests"] : []), ...skip.flatMap((f) => ["--exclude", f]), "--reporter=dot", "--reporter=json", "--outputFile.json", out];
  const r = sh("pnpm", args, { CI: "1" });
  let testsRun = 0;
  let failed = 0;
  try {
    const j = JSON.parse(readFileSync(out, "utf8"));
    testsRun = j.numTotalTests ?? 0;
    failed = j.numFailedTests ?? 0;
    if (!j.success && failed === 0) failed = 1;
  } catch {
    failed = r.status === 0 ? 0 : 1;
  }
  return { testsRun, failed, ...(scopedBase ? { scoped: true } : {}), detail: (r.stdout + r.stderr).slice(-1500) };
}

// D129: every activatable rung has a real executor that reports its true test count,
// so an activated rung can never pass with 0 tests and can never be blocked by a stub.
function readJson(p) {
  try {
    return JSON.parse(readFileSync(p, "utf8"));
  } catch {
    return null;
  }
}

function runDb() {
  const d = sh("node", ["tooling/run-db-tests.mjs"]);
  const j = readJson(rel(".verify", "db.json"));
  const testsRun = j?.testsRun ?? 0;
  let failed = j?.failed ?? 0;
  if (!j || (d.status && failed === 0)) failed = Math.max(failed, 1);
  // D239: name the failing tests first; the tail alone cut them off in CI logs.
  const all = d.stdout + d.stderr;
  const notOk = all.split("\n").filter((l) => /^\s*not ok\b|^\s+(error|message|failureType|exitCode|signal):|^# .*(Error|Abort|FATAL)/.test(l)).slice(0, 40).join("\n");
  return { testsRun, failed, detail: (notOk ? notOk + "\n...\n" : "") + all.slice(-1500) };
}

function runPlaywright(args, tag) {
  // E2E always runs against a fresh production build (rail BR-4), never a stale out/.
  // D276: the live-path specs click the real sign-in button, which needs a real-looking client id.
  const b = sh("pnpm", ["build"], { NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID: E2E_CLIENT_ID });
  if (b.status) return { testsRun: 0, failed: 1, detail: `build failed before ${tag}:\n` + (b.stdout + b.stderr).slice(-1500) };
  const out = rel(".verify", `playwright-${tag}.json`);
  // D131: on Alicia's Mac (no CI env) run Chromium only for speed; CI (CI=true, set by
  // GitHub Actions) runs all three engines in verify:full and in the e2e matrix, and
  // main only accepts merges with all of them green, so no engine is ever skipped.
  const engines = process.env.CI ? [] : ["--project=chromium"];
  const r = sh("pnpm", ["exec", "playwright", "test", ...args, ...engines, "--reporter=json"], {
    PLAYWRIGHT_JSON_OUTPUT_NAME: out,
    PLAYWRIGHT_JSON_OUTPUT_FILE: out,
  });
  const j = readJson(out);
  const s = j?.stats || {};
  const testsRun = (s.expected ?? 0) + (s.unexpected ?? 0) + (s.flaky ?? 0);
  // Flaky counts as failing (Definition of done: 3 of 3 or it fails).
  let failed = (s.unexpected ?? 0) + (s.flaky ?? 0);
  if (!j || (r.status && failed === 0)) failed = Math.max(failed, 1);
  return { testsRun, failed, detail: (r.stdout + r.stderr).slice(-1500) };
}

function runMutation() {
  // D131: locally, Stryker's incremental mode re-tests only mutants whose code or tests
  // changed (cache in reports/, gitignored). CI always runs the full mutation run, so the
  // score that gates every merge is never taken from the cache.
  const incremental = process.env.CI ? [] : ["--incremental"];
  const r = sh("pnpm", ["exec", "stryker", "run", "--reporters", "json,clear-text", ...incremental]);
  const j = readJson(rel("reports", "mutation", "mutation.json"));
  let testsRun = 0;
  for (const f of Object.values(j?.files || {})) testsRun += (f.mutants || []).length;
  // Stryker exits nonzero when the score is under thresholds.break (stryker.conf.json).
  const failed = !j || r.status ? 1 : 0;
  return { testsRun, failed, detail: (r.stdout + r.stderr).slice(-1500) };
}

function runLint() {
  const es = sh("pnpm", ["exec", "eslint", "."]);
  const css = sh("pnpm", ["exec", "stylelint", "src/**/*.css"]);
  const failed = (es.status ? 1 : 0) + (css.status ? 1 : 0);
  return { testsRun: 2, failed, detail: (es.stdout + es.stderr + css.stdout + css.stderr).slice(-1500) };
}

function runTypecheck() {
  // D202/D463: a needsProvider test imports modules its unmerged provider adds, so the typecheck
  // leaves out the same files the test rungs leave out (they are typechecked once they run).
  const skip = excludedFiles({ exclusions: readExclusions(ROOT), mode: excludeMode(), passingBps: readPassingBps(), root: ROOT }).filter((f) => /\.m?ts$/.test(f));
  let args = ["exec", "tsc", "--noEmit"];
  if (skip.length) {
    const base = JSON.parse(readFileSync(rel("tsconfig.json"), "utf8"));
    const conf = { extends: "../tsconfig.json", include: (base.include || []).map((g) => `../${g}`), exclude: [...(base.exclude || []), ...skip].map((g) => `../${g}`) };
    mkdirSync(rel(".verify"), { recursive: true });
    writeFileSync(rel(".verify", "tsconfig.typecheck.json"), JSON.stringify(conf, null, 2));
    args = ["exec", "tsc", "--noEmit", "-p", rel(".verify", "tsconfig.typecheck.json")];
  }
  const r = sh("pnpm", args);
  return { testsRun: 1, failed: r.status ? 1 : 0, detail: (r.stdout + r.stderr).slice(-1500) };
}

function runChecks(passingBps) {
  const checks = [];
  const add = (name, r) => checks.push({ name, ok: r.ok, violations: r.violations });
  add("focused-tests", scanFocusedTests([rel("src"), rel("tests")]));
  add("trivial-tests", scanTrivialTests([rel("tests")]));
  add("todo-stubs", scanTodoStubs([rel("src")]));
  add("stryker-disable", scanStrykerDisable([rel("src")]));
  add("secret-scan", scanSecrets({ paths: [rel("src"), rel("tooling"), rel("tests")] }));
  add("spec-tags", checkSpecTags({ dir: rel("tests", "acceptance"), root: ROOT }));
  add("dup-exports", scanDupExports([rel("src", "lib")]));
  add("self-email-route", scanSelfEmailRoutes({ root: ROOT }));
  add("exact-pins", checkExactPins(rel("package.json")));
  add("single-lockfile", checkSingleLockfile({ root: ROOT }));
  add("supply-chain-policy", checkSupplyChainPolicy(rel("pnpm-workspace.yaml")));
  add("verify-scripts-lock", checkVerifyScriptsLock({ root: ROOT }));
  add("claude-md", checkClaudeMd({ root: ROOT, maxLines: 150 }));
  if (existsSync(rel(".github", "workflows"))) add("workflow-lint", lintWorkflowsDir(rel(".github", "workflows")));
  add("site-server", scanServerCode([rel("src")]));
  add("site-hosts", scanHosts([rel("src")]));
  if (existsSync(rel("out"))) add("site-built", scanBuiltSite(rel("out")));
  // BP-14 GC-H1 (no code clicks, submits or sends on LinkedIn) and SEC-37 (extension permissions).
  add("linkedin-send", scanLinkedInSend([rel("src"), rel("extension")]));
  if (existsSync(rel("extension", "manifest.json"))) {
    add("extension-manifest", checkExtensionManifest(JSON.parse(readFileSync(rel("extension", "manifest.json"), "utf8"))));
  }
  add("bug-presence", checkBugTests({ root: ROOT, bps: passingBps }));

  const violations = [];
  for (const c of checks) if (!c.ok) for (const v of c.violations) violations.push(`[${c.name}] ${v}`);
  return { testsRun: checks.length, failed: violations.length ? 1 : 0, detail: violations.join("\n") };
}

function runRung(rung, passingBps) {
  if (rung.type === "test" && rung.activatedBy && !passingBps.includes(rung.activatedBy)) {
    return { name: rung.name, applicable: false, testsRun: 0, failed: 0, detail: "not applicable yet" };
  }
  let r;
  switch (rung.name) {
    case "checks": r = runChecks(passingBps); break;
    case "lint": r = runLint(); break;
    case "typecheck": r = runTypecheck(); break;
    case "unit": r = runVitest("tests/unit", "unit"); break;
    case "acceptance": r = runVitest("tests/acceptance", "acceptance"); break;
    case "contracts": r = runVitest("tests/contracts", "contracts"); break;
    case "bugs": r = runVitest("tests/bugs", "bugs"); break;
    case "database": r = runDb(); break;
    case "e2e": r = runPlaywright([], "e2e"); break;
    case "founder-day": r = runPlaywright(["tests/e2e/founder-day"], "founder-day"); break;
    case "control-inventory": r = runVitest("tests/e2e/control-inventory", "control-inventory"); break;
    case "performance": r = runVitest("tests/perf", "performance"); break;
    case "mutation": r = runMutation(); break;
    // BP-20: the eval rung replays every registered set, the stage swap and the E7 red team
    // against cassettes and fake models (never a live model, R37).
    case "evals": r = runVitest("tests/evals", "evals"); break;
    default:
      // An activated rung with no executor yet would be a real gap.
      r = { testsRun: 0, failed: 1, detail: `no executor for active rung ${rung.name}` };
  }
  return { name: rung.name, applicable: true, ...r };
}

export function fingerprint() {
  const r = sh("python3", [".claude/hooks/fingerprint.py"], { CLAUDE_PROJECT_DIR: ROOT });
  return (r.stdout || "").trim();
}

function currentBpName() {
  try {
    return readFileSync(rel(".verify", "current_bp"), "utf8").trim();
  } catch {
    return "";
  }
}

export function readPassingBps() {
  return [...new Set([...passingBpsFromBuildLog(ROOT), currentBpName()].filter(Boolean))];
}

// D186: CI runs the e2e and mutation rungs as parallel shards (tooling/ci-shards.mjs) and
// the rest of the ladder here with `--except e2e,mutation --out <part>`. A partial run
// writes only its part file, never .verify/result.json, so the Stop hook can never be
// satisfied by a partial ladder; `ci-shards.mjs merge` rebuilds the full result in CI.
export function partialOutPath(out) {
  if (!out) throw new Error("a partial ladder run (--except) needs --out <file>");
  if (path.basename(out) === "result.json") throw new Error("a partial ladder run may not write result.json");
  return out;
}

function parseArgs(argv) {
  const args = { mode: "full", except: [], out: null };
  const rest = [...argv];
  if (rest[0] && !rest[0].startsWith("--")) args.mode = rest.shift();
  while (rest.length) {
    const a = rest.shift();
    if (a === "--except") args.except = (rest.shift() || "").split(",").filter(Boolean);
    else if (a === "--out") args.out = rest.shift() || null;
    else throw new Error(`unknown argument ${a}`);
  }
  if (args.except.length) {
    partialOutPath(args.out);
    const known = new Set(loadRungs().map((r) => r.name));
    for (const n of args.except) if (!["e2e", "mutation"].includes(n) || !known.has(n)) throw new Error(`only e2e and mutation can run outside the ladder, got ${n}`);
  } else if (args.out) {
    throw new Error("--out is only for a partial ladder run (--except)");
  }
  return args;
}

function main() {
  const { mode, except, out } = parseArgs(process.argv.slice(2));
  mkdirSync(rel(".verify", "junit"), { recursive: true });
  const currentBp = currentBpName();
  const passingBps = readPassingBps();

  const results = [];
  for (const rung of ladder(mode).filter((r) => !except.includes(r.name))) {
    const t0 = Date.now();
    const res = runRung(rung, passingBps);
    res.seconds = Math.round((Date.now() - t0) / 1000);
    results.push(res);
  }

  const inactive = checkInactiveRungs(results, passingBps);
  const failed = results.reduce((a, r) => a + (r.failed || 0), 0) + inactive.length;
  const summary = results
    .map((r) => `${r.name}:${r.applicable === false ? "n/a" : r.failed ? `FAIL(${r.failed})` : `ok(${r.testsRun})`}`)
    .join(", ");

  const resultObj = {
    mode,
    bp: currentBp,
    fingerprint: fingerprint(),
    failed,
    summary,
    inactive_rungs_after_activation: inactive,
    rungs: results.map(rungRecord),
    totalSeconds: results.reduce((a, r) => a + (r.seconds || 0), 0),
    generatedAt: new Date().toISOString(),
  };
  if (except.length) resultObj.partial = { except };
  const outFile = out ? path.resolve(ROOT, out) : rel(".verify", "result.json");
  mkdirSync(path.dirname(outFile), { recursive: true });
  writeFileSync(outFile, JSON.stringify(resultObj, null, 2));

  console.log(`verify:${mode}${except.length ? ` (without ${except.join(", ")}: run as CI shards)` : ""} — ${summary}`);
  if (failed) {
    for (const r of results) if (r.failed) console.error(`\n[${r.name}]\n${r.detail || ""}`);
    if (inactive.length) console.error(`\ninactive rungs after activation: ${inactive.join(", ")}`);
    process.exit(1);
  }
  console.log("verify: all rungs green");
}

if (import.meta.main) main();
