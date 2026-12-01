// SEC-22/23/24: GitHub Actions hardening — SHA-pinned actions, least privilege,
// no dangerous triggers, no echoed secrets.
import { readFileSync } from "node:fs";
import path from "node:path";
import { walk, result } from "./_util.mjs";

const SHA40 = /^[0-9a-f]{40}$/;

export function lintWorkflow(rawText, name = "workflow") {
  const violations = [];
  // Strip YAML comments so a comment that merely mentions a trigger/permission is
  // not flagged (the SHA in a `uses:` line still parses — it ends before the space).
  const text = rawText.replace(/(^|[ \t])#.*$/gm, "$1");

  if (/\bpull_request_target\b/.test(text)) {
    violations.push(`${name}: uses pull_request_target (SEC-24 dangerous trigger)`);
  }
  if (/\bworkflow_run\b/.test(text)) {
    violations.push(`${name}: uses workflow_run (SEC-24 dangerous trigger)`);
  }
  if (/permissions:\s*write-all/.test(text)) {
    violations.push(`${name}: permissions: write-all (SEC-22 over-broad)`);
  }
  for (const m of text.matchAll(/echo[^\n]*\$\{\{\s*secrets\./g)) {
    void m;
    violations.push(`${name}: echoes a secret to the log (SEC-22)`);
  }
  for (const m of text.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)) {
    const ref = m[1];
    if (ref.startsWith("./") || ref.startsWith("docker://")) continue; // local
    const at = ref.lastIndexOf("@");
    if (at === -1) continue; // local/reusable by path
    const pinned = ref.slice(at + 1);
    if (!SHA40.test(pinned)) {
      violations.push(`${name}: action not pinned to a commit SHA: ${ref} (SEC-23)`);
    }
  }
  return result(violations);
}

export function lintWorkflowsDir(dir) {
  const violations = [];
  for (const file of walk(dir, { exts: [".yml", ".yaml"] })) {
    const r = lintWorkflow(readFileSync(file, "utf8"), path.basename(file));
    violations.push(...r.violations);
  }
  return result(violations);
}

if (import.meta.main) {
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const r = lintWorkflowsDir(path.join(root, ".github", "workflows"));
  if (!r.ok) {
    for (const v of r.violations) console.error(v);
    process.exit(1);
  }
  console.log("ok: workflows pass the lint");
}
