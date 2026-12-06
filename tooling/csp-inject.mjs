// Post-build CSP finaliser (SEC-11/SEC-29). A static site cannot issue per-request
// nonces, so the Content-Security-Policy in out/_headers pins `script-src 'self'` plus
// the SHA-256 hashes of every inline <script> Next emits into the static HTML. This runs
// after `next build` and rewrites only out/_headers — it never touches the HTML, so it
// can never break hydration. Best-effort: any problem is logged and the build continues.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { walk } from "./checks/_util.mjs";

const ROOT = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const OUT = path.join(ROOT, "out");
const HEADERS = path.join(OUT, "_headers");

function inlineScriptHashes() {
  const hashes = new Set();
  const INLINE = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  for (const file of walk([OUT], { exts: [".html"] })) {
    const html = readFileSync(file, "utf8");
    for (const m of html.matchAll(INLINE)) {
      const body = m[1];
      if (body.length === 0) continue;
      hashes.add(`'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`);
    }
  }
  return [...hashes];
}

function main() {
  try {
    if (!existsSync(HEADERS)) {
      console.log("csp-inject: no out/_headers (nothing to finalise)");
      return;
    }
    const hashes = inlineScriptHashes();
    if (hashes.length === 0) {
      console.log("csp-inject: no inline scripts found; _headers unchanged");
      return;
    }
    const original = readFileSync(HEADERS, "utf8");
    // Add the hashes right after `script-src 'self'` in the CSP line (first match only).
    const updated = original.replace(/script-src 'self'/, `script-src 'self' ${hashes.join(" ")}`);
    writeFileSync(HEADERS, updated);
    console.log(`csp-inject: pinned ${hashes.length} inline-script hash(es) into out/_headers`);
  } catch (e) {
    // Never fail the build on a CSP-finalise problem; the committed base CSP still ships.
    console.warn(`csp-inject: skipped (${e?.message ?? e})`);
  }
}

main();
