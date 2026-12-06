// Shared helpers for the rail checkers. Every checker returns { ok, violations }.
import { readFileSync, statSync, readdirSync } from "node:fs";
import path from "node:path";

const SKIP = new Set([
  "node_modules",
  ".next",
  "out",
  ".git",
  ".stryker-tmp",
  "coverage",
  "playwright-report",
  "test-results",
]);

/** Recursively collect files under the given path(s), optionally by extension. */
export function walk(paths, { exts } = {}) {
  const files = [];
  const visit = (p) => {
    let st;
    try {
      st = statSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) {
      if (SKIP.has(path.basename(p))) return;
      for (const entry of readdirSync(p)) visit(path.join(p, entry));
    } else if (st.isFile()) {
      if (!exts || exts.some((x) => p.endsWith(x))) files.push(p);
    }
  };
  for (const p of [].concat(paths)) visit(p);
  return files;
}

export function read(p) {
  return readFileSync(p, "utf8");
}

export function lineOf(text, index) {
  return text.slice(0, index).split("\n").length;
}

export function result(violations) {
  return { ok: violations.length === 0, violations };
}

// A '/' begins a regex literal (not division) when it sits in expression position. We
// approximate that by the previous significant (non-space) character emitted in code.
const REGEX_ALLOWED_AFTER = "(,;=:[!&|?";

/**
 * Blank out string/template/regex literals and comments, preserving newlines, so pattern
 * scanners match real CODE and not a pattern mentioned in a comment, a test description,
 * quoted fixture code, or inside a regex literal (whose quote chars would otherwise be
 * read as a string and swallow real code). Returned text has the same length/line map.
 */
export function stripCode(src) {
  let out = "";
  let i = 0;
  let state = "code";
  let quote = "";
  let prevSig = "";
  let inClass = false;
  while (i < src.length) {
    const c = src[i];
    const c2 = src[i + 1];
    if (state === "code") {
      if (c === "/" && c2 === "/") { state = "line"; out += "  "; i += 2; continue; }
      if (c === "/" && c2 === "*") { state = "block"; out += "  "; i += 2; continue; }
      if (c === "/" && (prevSig === "" || REGEX_ALLOWED_AFTER.includes(prevSig))) {
        state = "regex"; inClass = false; out += " "; i++; continue;
      }
      if (c === '"' || c === "'" || c === "`") { state = "str"; quote = c; out += " "; i++; continue; }
      out += c;
      if (!/\s/.test(c)) prevSig = c;
      i++;
      continue;
    }
    if (state === "line") { if (c === "\n") { state = "code"; out += "\n"; } else out += " "; i++; continue; }
    if (state === "block") {
      if (c === "*" && c2 === "/") { state = "code"; out += "  "; i += 2; }
      else { out += c === "\n" ? "\n" : " "; i++; }
      continue;
    }
    if (state === "str") {
      if (c === "\\") { out += "  "; i += 2; continue; }
      if (c === quote) { state = "code"; prevSig = quote; }
      out += c === "\n" ? "\n" : " ";
      i++;
      continue;
    }
    if (state === "regex") {
      if (c === "\\") { out += "  "; i += 2; continue; }
      if (c === "[") inClass = true;
      else if (c === "]") inClass = false;
      else if (c === "/" && !inClass) {
        state = "code";
        prevSig = "x"; // a regex literal is a value; a following '/' is division
        out += " ";
        i++;
        while (i < src.length && /[a-z]/i.test(src[i])) { out += " "; i++; } // flags
        continue;
      }
      out += c === "\n" ? "\n" : " ";
      i++;
      continue;
    }
  }
  return out;
}

/** Minimal CLI wrapper: run `fn(argvPaths)`, print violations, exit 1 if any. */
export function runCli(fn, argv = process.argv.slice(2)) {
  const r = fn(argv);
  if (!r.ok) {
    for (const v of r.violations) console.error(v);
    process.exit(1);
  }
  console.log("ok");
}
