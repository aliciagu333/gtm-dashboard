// The verify:* scripts in package.json must equal tooling/verify-scripts.lock.json,
// so no one can quietly change what `verify:fast` / `verify:full` run.
import { readFileSync } from "node:fs";
import path from "node:path";
import { result } from "./_util.mjs";

export function checkVerifyScriptsLock({ root }) {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  const lock = JSON.parse(readFileSync(path.join(root, "tooling", "verify-scripts.lock.json"), "utf8"));
  const current = {};
  for (const [k, v] of Object.entries(pkg.scripts || {})) {
    if (k.startsWith("verify:")) current[k] = v;
  }
  const violations = [];
  const keys = new Set([...Object.keys(current), ...Object.keys(lock)]);
  for (const k of keys) {
    if (current[k] !== lock[k]) {
      violations.push(`verify script "${k}" differs from the lock (${JSON.stringify(lock[k])} vs ${JSON.stringify(current[k])})`);
    }
  }
  return result(violations);
}
