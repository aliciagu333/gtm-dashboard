// CC-07 / SEC-25 / SEC-30: a dependency a PR ADDS must exist on the registry, be
// at least 14 days old, and be on the approved list (tooling/approved-packages.json).
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { result } from "./_util.mjs";

const DAY = 86_400_000;

/**
 * Pure classifier (injected registry) so it is testable without the network.
 * registry[name] === null means "not published"; otherwise { versions: {ver: isoDate} }.
 */
export function classifyAddedPackages({ added, approved, registry, now, minAgeDays = 14 }) {
  const violations = [];
  const approvedSet = new Set(approved);
  for (const [name, version] of Object.entries(added)) {
    const entry = registry[name];
    if (entry == null) {
      violations.push(`${name}: does not exist on the npm registry (hallucinated/slopsquat)`);
      continue;
    }
    const published = entry.versions?.[version];
    if (!published) {
      violations.push(`${name}@${version}: version not found on the registry`);
    } else {
      const ageDays = (now - Date.parse(published)) / DAY;
      if (ageDays < minAgeDays) {
        violations.push(`${name}@${version}: only ${ageDays.toFixed(1)} days old (min ${minAgeDays} days)`);
      }
    }
    if (!approvedSet.has(name)) {
      violations.push(`${name}: not on the approved list (tooling/approved-packages.json)`);
    }
  }
  return result(violations);
}

function depsOf(pkg) {
  return {
    ...(pkg.dependencies || {}),
    ...(pkg.devDependencies || {}),
    ...(pkg.optionalDependencies || {}),
  };
}

/** CLI (CI): compare current deps against a base ref and check each added one live. */
export async function cliCheck({ root = process.cwd(), baseRef = process.env.BASE_REF || "origin/main" } = {}) {
  const current = depsOf(JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")));
  let baseDeps = {};
  try {
    baseDeps = depsOf(JSON.parse(execSync(`git show ${baseRef}:package.json`, { cwd: root, encoding: "utf8" })));
  } catch {
    baseDeps = {}; // no base (first commit): treat all as baseline-approved
  }
  const added = {};
  for (const [name, version] of Object.entries(current)) {
    if (!(name in baseDeps)) added[name] = version.replace(/^[^\d]*/, "");
  }
  const approved = JSON.parse(readFileSync(path.join(root, "tooling", "approved-packages.json"), "utf8")).approved;
  const registry = {};
  for (const name of Object.keys(added)) {
    try {
      const times = JSON.parse(execSync(`npm view ${name} time --json`, { encoding: "utf8" }));
      registry[name] = { versions: times };
    } catch {
      registry[name] = null;
    }
  }
  return classifyAddedPackages({ added, approved, registry, now: Date.now() });
}

if (import.meta.main) {
  const r = await cliCheck({ root: process.env.CLAUDE_PROJECT_DIR || process.cwd() });
  if (!r.ok) {
    for (const v of r.violations) console.error(v);
    process.exit(1);
  }
  console.log("ok: no disallowed new dependencies");
}
