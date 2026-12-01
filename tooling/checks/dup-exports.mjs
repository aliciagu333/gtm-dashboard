// CC-09: a registry symbol defined in more than one place (duplicate/contradictory
// implementation after context loss) must be flagged.
import { walk, read, lineOf, result } from "./_util.mjs";

const EXPORT_RE =
  /export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g;

export function scanDupExports(paths) {
  const seen = new Map(); // name -> [ "file:line" ]
  for (const file of walk(paths, { exts: [".ts", ".tsx", ".mts", ".js", ".mjs"] })) {
    const text = read(file);
    let m;
    while ((m = EXPORT_RE.exec(text))) {
      const name = m[1];
      const where = `${file}:${lineOf(text, m.index)}`;
      if (!seen.has(name)) seen.set(name, []);
      seen.get(name).push(where);
    }
  }
  const violations = [];
  for (const [name, places] of seen) {
    if (places.length > 1) {
      violations.push(`duplicate export "${name}" defined at: ${places.join(", ")}`);
    }
  }
  return result(violations);
}

if (import.meta.main) {
  const { runCli } = await import("./_util.mjs");
  runCli(scanDupExports);
}
