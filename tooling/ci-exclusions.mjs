// D202: tests left out of a run on purpose, from one manifest (tests/ci-exclusions.json).
//   needsProvider  a test that needs a prompt that is not merged yet. It never runs on a pull
//                  request; on main it runs automatically once its provider prompt is passing
//                  (post-merge integration), so it can never block a PR and is never forgotten.
//   quarantine     a flaky NON-Tier-1 test, with the number of an open GitHub issue labeled
//                  `quarantine`. Left out of every run until the issue is closed and the entry
//                  removed. A Tier 1 test can never be quarantined (checkExclusions fails).
import { readFileSync } from "node:fs";
import path from "node:path";

export const TIER1_TEST_DIRS = ["tests/acceptance/", "tests/bugs/", "tests/contracts/", "tests/db/", "tests/e2e/control-inventory/"];

export function readExclusions(root = process.env.CLAUDE_PROJECT_DIR || process.cwd()) {
  try {
    const j = JSON.parse(readFileSync(path.join(root, "tests", "ci-exclusions.json"), "utf8"));
    return { needsProvider: j.needsProvider || [], quarantine: j.quarantine || [] };
  } catch {
    return { needsProvider: [], quarantine: [] };
  }
}

/** Files to leave out. mode "pr" = a pull request; anything else = main / manual / local. */
export function excludedFiles({ exclusions, mode, passingBps = [] }) {
  const out = new Set(exclusions.quarantine.map((q) => q.file));
  for (const t of exclusions.needsProvider) {
    if (mode === "pr" || !passingBps.includes(t.provider)) out.add(t.file);
  }
  return [...out].sort();
}

/** Problems with the manifest itself (empty list = fine). */
export function checkExclusions(exclusions) {
  const problems = [];
  for (const q of exclusions.quarantine) {
    if (!Number.isInteger(q.issue) || q.issue < 1) problems.push(`quarantine ${q.file}: needs the number of an open GitHub issue labeled quarantine`);
    if (TIER1_TEST_DIRS.some((d) => q.file.startsWith(d))) problems.push(`quarantine ${q.file}: a Tier 1 test can never be quarantined (fix the flake)`);
  }
  for (const t of exclusions.needsProvider) {
    if (!/^BP-\d+[a-z]?$/.test(t.provider || "")) problems.push(`needsProvider ${t.file}: provider must be a prompt id like BP-04a`);
  }
  return problems;
}

export function excludeMode(env = process.env) {
  return env.GITHUB_EVENT_NAME === "pull_request" ? "pr" : "main";
}
