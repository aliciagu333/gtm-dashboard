/**
 * BR-3 enforcement (D137): every state change goes through the one action wrapper. This
 * static scan finds a direct INSERT/UPDATE/DELETE issued via `.query(`/`.exec(` in any src
 * file that is neither on the write-path allowlist nor routed through the wrapper
 * (writeOnce / safeWrite / runAction). A committed acceptance test asserts it finds nothing,
 * so a careless direct write fails the build even though the equivalent eslint rule lives in
 * the sealed eslint.config.mjs (to be added by Alicia).
 */
import { readdirSync, readFileSync, existsSync } from "node:fs";
import path from "node:path";

const WRITE_CALL = /\.(?:query|exec)\(\s*[`"'][^`"']*\b(?:insert\s+into|update\s+[a-z_."]+\s+set|delete\s+from)\b/gi;
const WRAPPER_REF = /\b(?:writeOnce|safeWrite|writeInfra|runAction)\b/;

// Files that legitimately contain write SQL: the write path itself, migrations, and the
// one-time seed. Paths are relative to src/, POSIX-separated.
const ALLOWLIST = new Set([
  "lib/db/write.ts",
  "lib/db/action.ts",
  "lib/db/migrations.ts",
  "lib/db/migrate.ts",
  "lib/db/open.ts",
  // Sanctioned low-level infra writer: a redacted diagnostics log, never founder data (GC-G4).
  "lib/db/diagnostics.ts",
]);

export function findWritesInSource(source: string, opts: { routesThroughWrapper: boolean }): string[] {
  const writes = [...source.matchAll(WRITE_CALL)].map((m) => m[0]);
  if (writes.length === 0) return [];
  if (opts.routesThroughWrapper || WRAPPER_REF.test(source)) return [];
  return writes;
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (/\.(ts|tsx|mts)$/.test(e.name)) out.push(p);
  }
  return out;
}

export function scanForDirectWrites(srcRoot: string): string[] {
  const violations: string[] = [];
  for (const file of walk(srcRoot)) {
    const rel = path.relative(srcRoot, file).split(path.sep).join("/");
    if (ALLOWLIST.has(rel)) continue;
    const text = readFileSync(file, "utf8");
    const hits = findWritesInSource(text, { routesThroughWrapper: false });
    if (hits.length) violations.push(`${rel}: direct write outside the action wrapper — ${hits[0]}`);
  }
  return violations;
}
