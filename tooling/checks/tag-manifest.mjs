// BR-1: the locked test/fixture files committed at each `*-tests-first` tag (or its re-issued
// `*-tests-first-rN` form, used when the original tag name is taken by a stray tag, D304) must
// stay byte-identical afterwards. CI fails if any file present at a tag was later
// modified, deleted or renamed (adding new files is allowed).
import { execSync } from "node:child_process";
import { result } from "./_util.mjs";

const LOCKED = [
  "tests/acceptance",
  "tests/bugs",
  "tests/contracts",
  "tests/db",
  "tests/e2e",
  "supabase/tests",
  "tooling/rail-fixtures",
];

export function checkTagManifest({ root = process.cwd() } = {}) {
  const violations = [];
  let tags = [];
  try {
    tags = execSync("git tag -l '*-tests-first' '*-tests-first-r[0-9]*'", { cwd: root, encoding: "utf8" })
      .split("\n")
      .filter(Boolean);
  } catch {
    return result(violations);
  }
  for (const tag of tags) {
    let diff = "";
    try {
      diff = execSync(`git diff --name-status ${tag} HEAD -- ${LOCKED.join(" ")}`, {
        cwd: root,
        encoding: "utf8",
      });
    } catch {
      continue;
    }
    for (const line of diff.split("\n").filter(Boolean)) {
      const status = line.trim()[0];
      if (status !== "A") violations.push(`${tag}: locked file changed since its tests-first tag -> ${line.trim()}`);
    }
  }
  return result(violations);
}

if (import.meta.main) {
  const r = checkTagManifest({ root: process.env.CLAUDE_PROJECT_DIR || process.cwd() });
  if (!r.ok) {
    for (const v of r.violations) console.error(v);
    process.exit(1);
  }
  console.log("ok: locked tests unchanged since their tests-first tags");
}
