// Post-build CSP finaliser (SEC-11/SEC-29). A static site cannot issue per-request
// nonces, so the Content-Security-Policy in out/_headers pins `script-src 'self'` plus
// the SHA-256 hashes of every inline <script> Next emits into the static HTML. This runs
// after `next build` and rewrites only out/_headers — it never touches the HTML, so it
// can never break hydration. Any problem stops the build: a CSP without the hashes ships a blank site.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { readdirSync, statSync } from "node:fs";

const ROOT = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const OUT = path.join(ROOT, "out");
const HEADERS = path.join(OUT, "_headers");

/** Every .html file under dir. Its own walker on purpose: the shared one skips `out` by name,
 * which silently left the CSP without hashes and broke hydration on the live site (D189). */
export function htmlFiles(dir) {
  const out = [];
  const visit = (p) => {
    let st;
    try {
      st = statSync(p);
    } catch {
      return;
    }
    if (st.isDirectory()) for (const e of readdirSync(p)) visit(path.join(p, e));
    else if (st.isFile() && p.endsWith(".html")) out.push(p);
  };
  visit(dir);
  return out;
}

// `\ssrc=` so that a `data-src=` attribute does not make an inline script look external (D194).
export const INLINE_SCRIPT = /<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gi;

/** The SHA-256 CSP tokens of every inline <script> in the built HTML under `dir`. */
export function inlineScriptHashes(dir = OUT) {
  const hashes = new Set();
  const INLINE = new RegExp(INLINE_SCRIPT.source, "gi");
  for (const file of htmlFiles(dir)) {
    const html = readFileSync(file, "utf8");
    for (const m of html.matchAll(INLINE)) {
      const body = m[1];
      if (body.length === 0) continue;
      hashes.add(`'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`);
    }
  }
  return [...hashes];
}

/** Pin the hashes into a `_headers` text; returns the text unchanged when there are none. */
export function pinHashes(headersText, hashes) {
  if (hashes.length === 0) return headersText;
  // Idempotent: drop any hashes a previous run pinned, then pin this build's set.
  const cleaned = headersText.replace(/script-src 'self'(?: 'sha256-[A-Za-z0-9+/=]+')*/, "script-src 'self'");
  return cleaned.replace(/script-src 'self'/, `script-src 'self' ${hashes.join(" ")}`);
}

export function finaliseCsp({ outDir = OUT, headersFile = path.join(outDir, "_headers") } = {}) {
  if (!existsSync(headersFile)) return { ok: false, pinned: 0, reason: "no _headers in the build" };
  const hashes = inlineScriptHashes(outDir);
  if (hashes.length === 0) {
    // Not "nothing to do": a Next build always emits inline scripts, so none found means the
    // scan missed them and the deployed CSP would block hydration (D189).
    return { ok: false, pinned: 0, reason: "no inline scripts found in the build" };
  }
  const original = readFileSync(headersFile, "utf8");
  writeFileSync(headersFile, pinHashes(original, hashes));
  return { ok: true, pinned: hashes.length, hashes };
}

function main() {
  try {
    if (!existsSync(HEADERS)) {
      console.log("csp-inject: no out/_headers (nothing to finalise)");
      return;
    }
    const r = finaliseCsp();
    if (!r.ok) {
      // A CSP without the hashes blocks every inline script, so the app never starts: stop the
      // build rather than ship a site that only looks fine behind a header-less local server.
      console.error(`csp-inject: ${r.reason}`);
      process.exit(1);
    }
    console.log(`csp-inject: pinned ${r.pinned} inline-script hash(es) into out/_headers`);
  } catch (e) {
    // Fail the build: the base CSP without hashes blocks the app's own scripts (D189, D194).
    console.error(`csp-inject: failed (${e?.message ?? e})`);
    process.exit(1);
  }
}

if (import.meta.main) main();
