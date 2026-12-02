// The verification ladder (rail BR-4). `node tooling/verify.mjs fast|full` runs the
// ladder in order and writes .verify/result.json with the code fingerprint, the
// failed count, a summary, per-rung counts, and inactive_rungs_after_activation.
// The Stop hook reads that file; it never trusts a claim of "done" without it.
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
import { checkExactPins, checkSingleLockfile, checkSupplyChainPolicy } from "./checks/supply-chain.mjs";
import { checkVerifyScriptsLock } from "./checks/verify-scripts-lock.mjs";
import { checkClaudeMd } from "./checks/claude-md.mjs";
import { lintWorkflowsDir } from "./checks/workflow-lint.mjs";
import { scanServerCode, scanHosts, scanBuiltSite } from "./checks/site.mjs";
import { checkBugTests, passingBpsFromBuildLog } from "./checks/bug-presence.mjs";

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
    if (res.applicable === false || (res.testsRun ?? 0) === 0) inactive.push(res.name);
  }
  return inactive;
}

// ---- executors -------------------------------------------------------------

function sh(cmd, args, env = {}) {
  return spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env } });
}

function runVitest(dir, tag) {
  const out = rel(".verify", `vitest-${tag}.json`);
  const r = sh("pnpm", ["exec", "vitest", "run", dir, "--reporter=json", "--outputFile", out], { CI: "1" });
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
  return { testsRun, failed, detail: (r.stdout + r.stderr).slice(-1500) };
}

function runLint() {
  const es = sh("pnpm", ["exec", "eslint", "."]);
  const css = sh("pnpm", ["exec", "stylelint", "src/**/*.css"]);
  const failed = (es.status ? 1 : 0) + (css.status ? 1 : 0);
  return { testsRun: 2, failed, detail: (es.stdout + es.stderr + css.stdout + css.stderr).slice(-1500) };
}

function runTypecheck() {
  const r = sh("pnpm", ["exec", "tsc", "--noEmit"]);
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
  add("exact-pins", checkExactPins(rel("package.json")));
  add("single-lockfile", checkSingleLockfile({ root: ROOT }));
  add("supply-chain-policy", checkSupplyChainPolicy(rel("pnpm-workspace.yaml")));
  add("verify-scripts-lock", checkVerifyScriptsLock({ root: ROOT }));
  add("claude-md", checkClaudeMd({ root: ROOT, maxLines: 150 }));
  if (existsSync(rel(".github", "workflows"))) add("workflow-lint", lintWorkflowsDir(rel(".github", "workflows")));
  add("site-server", scanServerCode([rel("src")]));
  add("site-hosts", scanHosts([rel("src")]));
  if (existsSync(rel("out"))) add("site-built", scanBuiltSite(rel("out")));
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
    case "database": {
      const d = sh("node", ["tooling/run-db-tests.mjs"]);
      r = { testsRun: 0, failed: d.status ? 1 : 0, detail: (d.stdout + d.stderr).slice(-800) };
      break;
    }
    default:
      // An activated rung with no executor yet would be a real gap.
      r = { testsRun: 0, failed: 1, detail: `no executor for active rung ${rung.name}` };
  }
  return { name: rung.name, applicable: true, ...r };
}

function fingerprint() {
  const r = sh("python3", [".claude/hooks/fingerprint.py"], { CLAUDE_PROJECT_DIR: ROOT });
  return (r.stdout || "").trim();
}

function main() {
  const mode = process.argv[2] || "full";
  mkdirSync(rel(".verify", "junit"), { recursive: true });
  let currentBp = "";
  try {
    currentBp = readFileSync(rel(".verify", "current_bp"), "utf8").trim();
  } catch {
    /* none */
  }
  const passingBps = [...new Set([...passingBpsFromBuildLog(ROOT), currentBp].filter(Boolean))];

  const results = [];
  for (const rung of ladder(mode)) results.push(runRung(rung, passingBps));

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
    rungs: results.map((r) => ({ name: r.name, applicable: r.applicable, testsRun: r.testsRun, failed: r.failed })),
    generatedAt: new Date().toISOString(),
  };
  writeFileSync(rel(".verify", "result.json"), JSON.stringify(resultObj, null, 2));

  console.log(`verify:${mode} — ${summary}`);
  if (failed) {
    for (const r of results) if (r.failed) console.error(`\n[${r.name}]\n${r.detail || ""}`);
    if (inactive.length) console.error(`\ninactive rungs after activation: ${inactive.join(", ")}`);
    process.exit(1);
  }
  console.log("verify: all rungs green");
}

if (import.meta.main) main();
