// D630: "never re-runs" — the enrichment adapter (src/lib/enrich/adapter.ts) may be imported only by
// the ENRICH.run action (src/lib/enrich/actions.ts), so no job, timer or other module can call a
// vendor on its own. This check reports any other file that imports it.
import path from "node:path";
import { walk, read, lineOf, result } from "./_util.mjs";

const IMPORT = /(?:import|export)\s[^;]*?from\s+["']([^"']*enrich\/adapter|\.\/adapter)["']|import\(\s*["']([^"']*enrich\/adapter)["']\s*\)/g;

/** { root, paths? } -> { ok, violations }. Default: every .ts/.tsx file under src/. */
export function scanEnrichImports({ root, paths } = {}) {
  const base = root || process.cwd();
  const targets = paths && paths.length ? paths : [path.join(base, "src")];
  const enrichDir = path.join(base, "src", "lib", "enrich") + path.sep;
  const allowed = new Set([path.join(enrichDir, "actions.ts"), path.join(enrichDir, "adapter.ts")]);
  const violations = [];
  for (const file of walk(targets, { exts: [".ts", ".tsx"] })) {
    if (allowed.has(file)) continue;
    const raw = read(file);
    for (const m of raw.matchAll(IMPORT)) {
      const spec = m[1] ?? m[2] ?? "";
      // "./adapter" only means the enrichment adapter inside src/lib/enrich/.
      if (spec === "./adapter" && !file.startsWith(enrichDir)) continue;
      violations.push(`${path.relative(base, file) || file}:${lineOf(raw, m.index)}: imports the enrichment adapter; only the ENRICH.run action may (D630)`);
    }
  }
  return result(violations);
}
