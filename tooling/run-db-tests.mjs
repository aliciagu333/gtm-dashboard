// Database rung harness (PGlite, rail BR-4). Runs every tests/db/*.test.{mjs,ts}
// under `node --test` (TypeScript through tsx), counts tests from the TAP summary,
// writes .verify/db.json = { testsRun, failed } and exits nonzero on any failure.
// Before BP-01a there are no tests/db files: it reports "not applicable yet" (D129).
import { walk } from "./checks/_util.mjs";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { excludedFiles, readExclusions, excludeMode } from "./ci-exclusions.mjs";
import { passingBpsFromBuildLog } from "./checks/bug-presence.mjs";

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
// D202/D499: tests/ci-exclusions.json applies to this rung too (a db test that needs an unmerged
// provider's tables runs on main once that provider is passing; a quarantined flake is left out).
const skip = new Set(excludedFiles({ exclusions: readExclusions(root), mode: excludeMode(), passingBps: passingBpsFromBuildLog(root), root }));
const files = walk(path.join(root, "tests", "db"), { exts: [".test.mjs", ".test.ts"] }).filter(
  (f) => !skip.has(path.relative(root, f).split(path.sep).join("/")),
);
mkdirSync(path.join(root, ".verify"), { recursive: true });
const write = (o) => writeFileSync(path.join(root, ".verify", "db.json"), JSON.stringify(o, null, 2));

if (files.length === 0) {
  write({ testsRun: 0, failed: 0, applicable: false });
  console.log("database rung: not applicable yet (no tests/db) — activates at BP-01a");
  process.exit(0);
}

const r = spawnSync(process.execPath, ["--import", "tsx", "--test", "--test-reporter=tap", ...files], {
  cwd: root,
  encoding: "utf8",
  env: { ...process.env, CI: "1" },
});
const out = (r.stdout || "") + (r.stderr || "");
const num = (key) => {
  const m = out.match(new RegExp(`^# ${key} (\\d+)`, "m"));
  return m ? Number(m[1]) : null;
};
const tests = num("tests");
const fail = num("fail");
const cancelled = num("cancelled") ?? 0;
// No parseable summary, or a nonzero exit with no counted failure, is a failure (never a silent pass).
const testsRun = tests ?? 0;
let failed = (fail ?? 0) + cancelled;
if (tests === null || (r.status !== 0 && failed === 0)) failed = Math.max(failed, 1);
write({ testsRun, failed, applicable: true });
console.log(out.slice(-4000));
console.log(`database rung: ${testsRun} test(s), ${failed} failed, ${files.length} file(s)`);
process.exit(failed ? 1 : 0);
