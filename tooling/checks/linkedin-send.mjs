// BP-14 GC-H1 CI proof, static half (F-S4-18, LINKEDIN_HELPER "Keeping founder presses Send
// verifiable"): no code or extension file clicks, submits, presses Enter or sends on LinkedIn.
// - In LinkedIn code (a path containing "linkedin", or the extension/ folder): no `.click()`,
//   `.submit()` / `requestSubmit`, `dispatchEvent` or synthetic Keyboard/Mouse/Pointer events, no
//   "Enter" key literal, no send-button selector.
// - Everywhere scanned: no network call (fetch, XHR, sendBeacon, EventSource, WebSocket) to a
//   LinkedIn host, no LinkedIn API or invitation endpoint, no LinkedIn media/short-link URL (an
//   image or script load), and every window.open carries "noopener" (the founder-requested
//   profile tab is a navigation, not an app request).
// The network half (a recorder in the browser) is tests/e2e/bp-14-linkedin.spec.ts.
import path from "node:path";
import { walk, read, lineOf, result, stripCode } from "./_util.mjs";

const EXTS = [".ts", ".tsx", ".mts", ".js", ".mjs", ".html"];

const SCOPED_CODE = [
  [/\.click\s*\(/g, "a .click() call"],
  [/\.submit\s*\(/g, "a form .submit() call"],
  [/\brequestSubmit\b/g, "a requestSubmit call"],
  [/\bdispatchEvent\s*\(/g, "dispatchEvent (synthetic events)"],
  [/\bnew\s+(?:Keyboard|Mouse|Pointer|Input)Event\b/g, "a synthetic key or mouse event"],
  [/\b(?:keyCode|initKeyboardEvent)\b/g, "key event construction"],
];
const SCOPED_RAW = [
  [/["'`]Enter["'`]/g, "an Enter key literal"],
  [/msg-form__send|send-button|send-invite|artdeco-button--primary/gi, "a LinkedIn send-button selector"],
];
const LI_HOST = String.raw`(?:[a-z0-9-]+\.)*(?:linkedin\.com|licdn\.com|lnkd\.in)`;
const GLOBAL_RAW = [
  [new RegExp(String.raw`\b(?:fetch|sendBeacon|EventSource|WebSocket|XMLHttpRequest)\b[^;\n]*?["'\`]https?://${LI_HOST}`, "gi"), "a network call to LinkedIn"],
  [new RegExp(String.raw`https?://${LI_HOST}/(?:voyager|li/track|psettings|feed/|messaging/|mynetwork|uas/)`, "gi"), "a LinkedIn API, page or invitation endpoint"],
  [/normInvitations|growth\/invit|\/invitation(?:s)?\b/gi, "a LinkedIn invitation endpoint"],
  [/https?:\/\/(?:[a-z0-9-]+\.)*(?:licdn\.com|lnkd\.in)/gi, "a LinkedIn media or short-link URL (image or script load)"],
];

function isScoped(file, roots) {
  const norm = file.replace(/\\/g, "/").toLowerCase();
  if (norm.includes("linkedin")) return true;
  return roots.some((r) => {
    const rel = path.relative(r, file).replace(/\\/g, "/");
    return !rel.startsWith("..") && (path.basename(r) === "extension" || rel.startsWith("extension/"));
  });
}

/** window.open(...) calls whose argument list lacks "noopener". */
function openerViolations(text, code) {
  const out = [];
  const re = /\bwindow\.open\s*\(/g;
  for (const m of code.matchAll(re)) {
    let depth = 0;
    let end = m.index + m[0].length - 1;
    for (let i = end; i < text.length; i++) {
      if (code[i] === "(") depth++;
      else if (code[i] === ")" && --depth === 0) {
        end = i;
        break;
      }
    }
    if (!/noopener/.test(text.slice(m.index, end + 1))) out.push(m.index);
  }
  return out;
}

export function scanLinkedInSend(paths) {
  const roots = [].concat(paths);
  const violations = [];
  for (const file of walk(roots, { exts: EXTS })) {
    const text = read(file);
    const code = stripCode(text);
    if (isScoped(file, roots)) {
      for (const [re, what] of SCOPED_CODE) for (const m of code.matchAll(re)) violations.push(`${file}:${lineOf(text, m.index)}: ${what} in LinkedIn code (GC-H1)`);
      for (const [re, what] of SCOPED_RAW) for (const m of text.matchAll(re)) violations.push(`${file}:${lineOf(text, m.index)}: ${what} (GC-H1)`);
    }
    for (const [re, what] of GLOBAL_RAW) for (const m of text.matchAll(re)) violations.push(`${file}:${lineOf(text, m.index)}: ${what} (GC-H1)`);
    for (const at of openerViolations(text, code)) violations.push(`${file}:${lineOf(text, at)}: window.open without "noopener" (GC-H1)`);
  }
  return result(violations);
}

if (import.meta.main) {
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const r = scanLinkedInSend([path.join(root, "src"), path.join(root, "extension")]);
  if (!r.ok) {
    for (const v of r.violations) console.error(v);
    process.exit(1);
  }
  console.log("ok: no code clicks, submits or sends on LinkedIn (GC-H1)");
}
