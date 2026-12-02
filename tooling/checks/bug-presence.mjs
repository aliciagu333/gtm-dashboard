// BR-4: for every prompt marked passing in BUILD_LOG (plus the current prompt),
// every bug-register row homed/re-tested there must have a test file.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { result } from "./_util.mjs";

export function passingBpsFromBuildLog(root) {
  let text = "";
  try {
    text = readFileSync(path.join(root, "docs", "BUILD_LOG.md"), "utf8");
  } catch {
    return [];
  }
  const bps = new Set();
  for (const line of text.split("\n")) {
    const m = line.match(/^\|\s*(BP-[0-9a-z]+)\s*\|/i);
    if (m && /\bpass/i.test(line) && !/FAILING/i.test(line)) bps.add(m[1]);
  }
  return [...bps];
}

export function checkBugTests({ root, bps }) {
  const violations = [];
  for (const bp of bps) {
    const r = spawnSync("python3", [path.join(root, "scripts", "bugs_for.py"), bp, "--check"], {
      cwd: root,
      encoding: "utf8",
    });
    const out = (r.stdout || "") + (r.stderr || "");
    if (r.status !== 0) {
      // A prompt that isn't in BUILD_PLAN (e.g. BP-00) has no rows to check — skip.
      if (/is not a prompt in/i.test(out)) continue;
      violations.push(`${bp}: ${out.trim()}`);
    }
  }
  return result(violations);
}
