// D118 / SEC-50 / SEC-52: the product is a static site with no server of ours and
// a strict network allowlist. Flag server routes/actions, calls to off-allowlist
// hosts in our code, and any API-key-shaped string in the built site.
import { readFileSync } from "node:fs";
import path from "node:path";
import { walk, read, lineOf, result } from "./_util.mjs";
import { scanText } from "./secret-scan.mjs";

const CODE_EXTS = [".ts", ".tsx", ".mts", ".js", ".mjs"];

// Network allowlist (CSP connect-src): self + Anthropic + Google sign-in/APIs + DNS, plus
// docs.google.com for Google Picker's frame (BP-32, D652, SEC-50), plus the two Microsoft hosts
// below (D591), each scoped to one file.
const ALLOWED_HOST = (host) =>
  host === "api.anthropic.com" ||
  host === "dns.google" ||
  host === "accounts.google.com" ||
  host === "apis.google.com" ||
  host === "docs.google.com" ||
  host === "oauth2.googleapis.com" ||
  host === "www.googleapis.com" ||
  host === "googleapis.com" ||
  host.endsWith(".googleapis.com");

// D591 (BP-26): the two Microsoft hosts Outlook needs, each callable from ONE file only: Graph
// from the Outlook adapter, the sign-in host from the Microsoft sign-in module. No wildcard.
const SCOPED_HOSTS = {
  "graph.microsoft.com": "src/lib/mail/outlook.ts",
  "login.microsoftonline.com": "src/lib/auth/microsoft.ts",
};
const scopedOk = (host, file) => {
  const only = SCOPED_HOSTS[host];
  return !!only && file.replace(/\\/g, "/").endsWith("/" + only);
};

const ROUTE_EXPORT = /export\s+(?:async\s+)?function\s+(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b/;
const USE_SERVER = /["']use server["']/;

export function scanServerCode(paths) {
  const violations = [];
  for (const file of walk(paths, { exts: CODE_EXTS })) {
    const base = path.basename(file);
    const text = read(file);
    if (/^route\.(ts|tsx|js|mjs)$/.test(base)) {
      violations.push(`${file}: server route handler file (no server in a static app)`);
    }
    if (/\/api\//.test(file.replace(/\\/g, "/"))) {
      violations.push(`${file}: lives under an API route folder (no server in a static app)`);
    }
    if (USE_SERVER.test(text)) {
      violations.push(`${file}: "use server" directive (no server actions in a static app)`);
    }
    const r = ROUTE_EXPORT.exec(text);
    if (r) violations.push(`${file}: exports a route handler ${r[1]}`);
  }
  return result(violations);
}

export function scanHosts(paths) {
  const violations = [];
  // Only network CALLS count (fetch/XHR/EventSource/WebSocket/navigator.sendBeacon),
  // not config values or data URLs. A static page's network reach is a CSP concern.
  const CALL = /\b(?:fetch|sendBeacon|EventSource|WebSocket|XMLHttpRequest)\b[^;\n]*?["'`]https?:\/\/([^/"'`\s)]+)/g;
  for (const file of walk(paths, { exts: CODE_EXTS })) {
    const text = read(file);
    for (const m of text.matchAll(CALL)) {
      const host = m[1].toLowerCase();
      if (SCOPED_HOSTS[host]) {
        if (!scopedOk(host, file)) violations.push(`${file}:${lineOf(text, m.index)}: ${host} may be called only from ${SCOPED_HOSTS[host]} (D591)`);
      } else if (!ALLOWED_HOST(host)) {
        violations.push(`${file}:${lineOf(text, m.index)}: network call to off-allowlist host ${host}`);
      }
    }
  }
  return result(violations);
}

export function scanBuiltSite(outDir) {
  const violations = [];
  for (const file of walk(outDir, { exts: [".js", ".mjs", ".html", ".css", ".json", ".txt"] })) {
    const text = readFileSync(file, "utf8");
    for (const hit of scanText(text)) {
      violations.push(`${file}:${lineOf(text, hit.index)}: ${hit.name} in built site`);
    }
  }
  return result(violations);
}

export function scanSite({ appDir, outDir }) {
  const violations = [];
  if (appDir) {
    violations.push(...scanServerCode([appDir]).violations);
    violations.push(...scanHosts([appDir]).violations);
  }
  if (outDir) violations.push(...scanBuiltSite(outDir).violations);
  return result(violations);
}

if (import.meta.main) {
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const r = scanSite({ appDir: path.join(root, "src"), outDir: path.join(root, "out") });
  if (!r.ok) {
    for (const v of r.violations) console.error(v);
    process.exit(1);
  }
  console.log("ok: static-site checks pass");
}
