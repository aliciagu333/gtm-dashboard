// CC-26: ban committed .only / .skip / .todo / .fixme in tests.
import { walk, read, lineOf, result, stripCode } from "./_util.mjs";

const PATTERNS = [
  /\b(?:describe|it|test|suite|bench)\s*\.\s*(only|skip|todo|fixme)\b/g,
  /\b(?:describe|it|test)\s*\.\s*(each|concurrent)?\s*\.\s*(only|skip)\b/g,
];

export function scanFocusedTests(paths) {
  const violations = [];
  for (const file of walk(paths, { exts: [".ts", ".tsx", ".mts", ".js", ".mjs"] })) {
    const text = stripCode(read(file));
    for (const re of PATTERNS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        violations.push(`${file}:${lineOf(text, m.index)}: focused/skipped test (${m[0].trim()})`);
      }
    }
  }
  return result(violations);
}

if (import.meta.main) {
  const { runCli } = await import("./_util.mjs");
  runCli(scanFocusedTests);
}
