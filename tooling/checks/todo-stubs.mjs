// CC-12: ban TODO/FIXME/XXX and not-implemented stubs in shipped source.
import { walk, read, lineOf, result } from "./_util.mjs";

const PATTERNS = [
  /\b(TODO|FIXME|XXX)\b/g,
  /not\s+implemented/gi,
  /throw\s+new\s+Error\(\s*['"`]not implemented/gi,
];
// An issue link makes a TODO allowed (CC-12): `TODO(#123)` or `TODO #123`.
const ALLOWED = /(TODO|FIXME|XXX)\s*[:(]?\s*#\d+/i;

export function scanTodoStubs(paths) {
  const violations = [];
  for (const file of walk(paths, { exts: [".ts", ".tsx", ".mts", ".js", ".mjs", ".css"] })) {
    const text = read(file);
    for (const re of PATTERNS) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(text))) {
        const lineStart = text.lastIndexOf("\n", m.index) + 1;
        const lineEnd = text.indexOf("\n", m.index);
        const line = text.slice(lineStart, lineEnd === -1 ? undefined : lineEnd);
        if (ALLOWED.test(line)) continue;
        violations.push(`${file}:${lineOf(text, m.index)}: ${m[0]}`);
      }
    }
  }
  return result(violations);
}

if (import.meta.main) {
  const { runCli } = await import("./_util.mjs");
  runCli(scanTodoStubs);
}
