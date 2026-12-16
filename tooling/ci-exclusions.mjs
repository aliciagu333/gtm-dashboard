// D202: tests left out of a run on purpose, from one manifest (tests/ci-exclusions.json).
//   needsProvider  a test that needs a prompt that is not merged yet. It never runs on a pull
//                  request; on main it runs automatically once its provider prompt is passing
//                  (post-merge integration), so it can never block a PR and is never forgotten.
//   quarantine     a flaky NON-Tier-1 test, with the number of an open GitHub issue labeled
//                  `quarantine`. Left out of every run until the issue is closed and the entry
//                  removed. A Tier 1 test can never be quarantined (checkExclusions fails).
import { readFileSync } from "node:fs";
import path from "node:path";

export const TIER1_TEST_DIRS = ["tests/acceptance/", "tests/bugs/", "tests/contracts/", "tests/db/", "tests/e2e/control-inventory/", "tests/drills/"];

export function readExclusions(root = process.env.CLAUDE_PROJECT_DIR || process.cwd()) {
  try {
    const j = JSON.parse(readFileSync(path.join(root, "tests", "ci-exclusions.json"), "utf8"));
    return { needsProvider: j.needsProvider || [], quarantine: j.quarantine || [] };
  } catch {
    return { needsProvider: [], quarantine: [] };
  }
}

const norm = (f) => path.posix.normalize(String(f).replace(/\\/g, "/")).replace(/^\.\//, "");

/** Tier 1 test: in a Tier 1 folder, or an e2e spec that carries an @ctl control tag. */
export function isTier1Test(file, root = process.env.CLAUDE_PROJECT_DIR || process.cwd()) {
  const f = norm(file);
  if (TIER1_TEST_DIRS.some((d) => f.startsWith(d))) return true;
  if (/^tests\/e2e\/.+\.spec\.ts$/.test(f)) {
    try {
      return readFileSync(path.join(root, f), "utf8").includes("@ctl");
    } catch {
      return true; // cannot read it: treat as Tier 1 (fail closed)
    }
  }
  return false;
}

/** Files to leave out. mode "pr" = a pull request; anything else = main / manual / local.
 *  A quarantine entry for a Tier 1 test is ignored here (the test still runs) and reported by checkExclusions. */
export function excludedFiles({ exclusions, mode, passingBps = [], root }) {
  const out = new Set(exclusions.quarantine.filter((q) => !isTier1Test(q.file, root)).map((q) => norm(q.file)));
  // D239: a pull request skips a needsProvider test only while its provider is not passing, the
  // same rule as main. Skipping them on every PR (D202) let PRs go green while main went red.
  void mode;
  for (const t of exclusions.needsProvider) {
    if (!passingBps.includes(t.provider)) out.add(norm(t.file));
  }
  return [...out].sort();
}

/** Problems with the manifest itself (empty list = fine). */
export function checkExclusions(exclusions, root) {
  const problems = [];
  for (const q of exclusions.quarantine) {
    if (!Number.isInteger(q.issue) || q.issue < 1) problems.push(`quarantine ${q.file}: needs the number of an open GitHub issue labeled quarantine`);
    if (isTier1Test(q.file, root)) problems.push(`quarantine ${q.file}: a Tier 1 test can never be quarantined (fix the flake)`);
  }
  for (const t of exclusions.needsProvider) {
    if (!/^BP-\d+[a-z]?$/.test(t.provider || "")) problems.push(`needsProvider ${t.file}: provider must be a prompt id like BP-04a`);
  }
  return problems;
}

export function excludeMode(env = process.env) {
  return env.GITHUB_EVENT_NAME === "pull_request" ? "pr" : "main";
}
