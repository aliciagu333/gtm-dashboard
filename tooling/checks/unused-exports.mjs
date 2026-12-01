// CC-21: an exported symbol that nothing imports is dead code that can mask the
// real path. (Full enforcement over src/server activates once that folder exists.)
import { walk, read, result } from "./_util.mjs";
import path from "node:path";

const EXPORT_RE =
  /export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/g;

export function scanUnusedExports({ targets, importers, importersDir }) {
  const targetSet = new Set(targets.map((t) => path.resolve(t)));
  let importerFiles = [];
  if (importers) importerFiles = importers;
  else if (importersDir) {
    importerFiles = walk(importersDir, { exts: [".ts", ".tsx", ".mts", ".js", ".mjs"] });
  }
  const importerText = importerFiles
    .filter((f) => !targetSet.has(path.resolve(f)))
    .map((f) => read(f))
    .join("\n");

  const violations = [];
  for (const file of targets) {
    const text = read(file);
    let m;
    while ((m = EXPORT_RE.exec(text))) {
      const name = m[1];
      const used = new RegExp(`\\b${name}\\b`).test(importerText);
      if (!used) violations.push(`${file}: export "${name}" is never imported`);
    }
  }
  return result(violations);
}
