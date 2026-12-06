// BR-4: for every prompt marked passing in BUILD_LOG (plus the current prompt),
// every bug-register row homed/re-tested there must have a test file.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { result } from "./_util.mjs";

// D177: builders write their row to docs/build-log/BP-NN.md; a docs thread folds rows into
// BUILD_LOG.md after merges. Read both so a passing prompt activates its rungs either way.
function buildLogTexts(root) {
  const texts = [];
  try {
    texts.push(readFileSync(path.join(root, "docs", "BUILD_LOG.md"), "utf8"));
  } catch {
    // no BUILD_LOG.md yet
  }
  const dir = path.join(root, "docs", "build-log");
  let names = [];
  try {
    names = readdirSync(dir).filter((n) => /^BP-[0-9a-z]+\.md$/i.test(n));
  } catch {
    // no per-prompt folder yet
  }
  for (const n of names.sort()) texts.push(readFileSync(path.join(dir, n), "utf8"));
  return texts;
}

export function passingBpsFromBuildLog(root) {
  const bps = new Set();
  for (const line of buildLogTexts(root).join("\n").split("\n")) {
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
