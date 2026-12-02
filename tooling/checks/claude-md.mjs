// CC-29: CLAUDE.md must stay short so critical rules are not lost.
import { readFileSync } from "node:fs";
import path from "node:path";
import { result } from "./_util.mjs";

export function checkClaudeMd({ root, maxLines = 150 }) {
  const text = readFileSync(path.join(root, "CLAUDE.md"), "utf8");
  const lines = text.split("\n").length;
  const violations = [];
  if (lines > maxLines) {
    violations.push(`CLAUDE.md is ${lines} lines (max ${maxLines}); move zero-exception rules to hooks/lint`);
  }
  return result(violations);
}
