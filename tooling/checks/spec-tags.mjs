// CC-34 / CC-14: every acceptance test carries an @spec: tag that resolves to a
// prompt or doc line. Tag form:  @spec: <relpath> "<optional note that must appear
// verbatim in that file>"
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { walk, read, result } from "./_util.mjs";

const IT_RE = /\b(?:it|test)\s*\(/g;
const SPEC_RE = /@spec:\s*(\S+)[ \t]*([^\n]*)/g;

// Replace string literals and comments with blanks so `it(`/`test(` embedded in a
// string (e.g. fixture code quoted inside a test) is not miscounted as a real test.
function stripCode(src) {
  let out = "";
  let i = 0;
  let state = "code";
  let quote = "";
  while (i < src.length) {
    const c = src[i];
    const c2 = src[i + 1];
    if (state === "code") {
      if (c === "/" && c2 === "/") { state = "line"; i += 2; continue; }
      if (c === "/" && c2 === "*") { state = "block"; i += 2; continue; }
      if (c === '"' || c === "'" || c === "`") { state = "str"; quote = c; i++; continue; }
      out += c; i++; continue;
    }
    if (state === "line") { if (c === "\n") { state = "code"; out += "\n"; } i++; continue; }
    if (state === "block") { if (c === "*" && c2 === "/") { state = "code"; i += 2; } else i++; continue; }
    if (state === "str") {
      if (c === "\\") { i += 2; continue; }
      if (c === quote) state = "code";
      i++;
      continue;
    }
  }
  return out;
}

function sourcesFrom({ paths, dir, inline }) {
  const sources = [];
  if (paths) for (const p of paths) sources.push({ name: p, text: read(p) });
  if (dir) {
    for (const f of walk(dir, { exts: [".test.ts", ".test.mts", ".test.tsx"] })) {
      sources.push({ name: f, text: read(f) });
    }
  }
  if (inline) for (const i of inline) sources.push({ name: i.name, text: i.text });
  return sources;
}

export function checkSpecTags({ paths, dir, inline, root }) {
  const violations = [];
  for (const { name, text } of sourcesFrom({ paths, dir, inline })) {
    const itCount = (stripCode(text).match(IT_RE) || []).length;
    const specs = [...text.matchAll(SPEC_RE)];
    if (itCount > 0 && specs.length === 0) {
      violations.push(`${name}: has test(s) but no @spec tag (CC-34)`);
      continue;
    }
    if (specs.length < itCount) {
      violations.push(`${name}: ${itCount - specs.length} assertion(s) without an @spec tag`);
    }
    for (const m of specs) {
      const rel = m[1];
      let note = (m[2] || "").trim().replace(/^"(.*)"$/s, "$1");
      note = note.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
      const abs = path.join(root, rel);
      if (!existsSync(abs)) {
        violations.push(`${name}: @spec path not found: ${rel}`);
        continue;
      }
      if (note && !readFileSync(abs, "utf8").includes(note)) {
        violations.push(`${name}: @spec note not found in ${rel}: "${note}"`);
      }
    }
  }
  return result(violations);
}

if (import.meta.main) {
  const { runCli } = await import("./_util.mjs");
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  runCli((argv) => checkSpecTags({ dir: argv[0] || "tests/acceptance", root }));
}
