// BP-09b (SEC-29, SEC-50, SEC-51): check the security headers twice.
//   checkHeadersFile(text)            before upload: the built out/_headers must carry every
//                                     required header and a CSP whose connect-src stays inside
//                                     CONNECT_SRC, so a build that calls an unknown host never ships.
//   checkDeployedHeaders(map, {env})  after upload: the live response headers (smoke.mjs), plus
//                                     X-Robots-Tag: noindex on staging and previews (D420).
// CLI: node tooling/ops/check-headers.mjs [out/_headers] [--env staging|production]
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { CONNECT_SRC } from "../../src/lib/app/security-headers.ts";
import { inlineScriptHashes } from "../csp-inject.mjs";

const REQUIRED = [
  ["content-security-policy", "Content-Security-Policy"],
  ["strict-transport-security", "Strict-Transport-Security (HSTS)"],
  ["x-content-type-options", "X-Content-Type-Options: nosniff"],
  ["referrer-policy", "Referrer-Policy"],
  ["permissions-policy", "Permissions-Policy"],
];

/** Header lines of a Cloudflare Pages `_headers` file, lower-cased names (the `/*` rule). */
export function parseHeadersFile(text) {
  const headers = {};
  let inAll = false;
  for (const line of String(text).split("\n")) {
    if (/^\S/.test(line)) {
      inAll = line.trim() === "/*";
      continue;
    }
    const m = line.match(/^\s+([A-Za-z0-9-]+):\s*(.*)$/);
    if (m && inAll) headers[m[1].toLowerCase()] = m[2].trim();
  }
  return headers;
}

/** CSP string -> Map(directive -> tokens). */
export function parseCsp(csp) {
  const out = new Map();
  for (const part of String(csp).split(";")) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length) out.set(tokens[0].toLowerCase(), tokens.slice(1));
  }
  return out;
}

function cspViolations(csp) {
  const v = [];
  const d = parseCsp(csp);
  const connect = d.get("connect-src");
  if (!connect) {
    v.push("content-security-policy has no connect-src: any host could be called (SEC-51)");
  } else {
    const allowed = new Set(CONNECT_SRC);
    for (const host of connect) {
      if (!allowed.has(host)) v.push(`content-security-policy connect-src allows a host outside the allowlist: ${host} (SEC-51)`);
    }
  }
  const script = d.get("script-src") ?? d.get("default-src");
  if (!script) v.push("content-security-policy has no script-src");
  else {
    for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "*", "data:", "http:", "https:"]) {
      if (script.includes(bad)) v.push(`content-security-policy script-src allows ${bad} (SEC-11)`);
    }
  }
  const tt = d.get("require-trusted-types-for");
  if (!tt || !tt.includes("'script'")) v.push("content-security-policy is missing require-trusted-types-for 'script' (Trusted Types)");
  return v;
}

/**
 * The live (or built) header map, lower-cased names. env "production" must not carry noindex;
 * every other environment (staging, preview) must.
 */
export function checkDeployedHeaders(rawHeaders, { env = "production" } = {}) {
  const h = {};
  for (const [k, val] of Object.entries(rawHeaders ?? {})) h[k.toLowerCase()] = String(val);
  const violations = [];
  for (const [key, label] of REQUIRED) {
    if (!h[key] || !h[key].trim()) violations.push(`${key} is missing (${label})`);
  }
  if (h["content-security-policy"]) violations.push(...cspViolations(h["content-security-policy"]));
  if (h["x-content-type-options"] && h["x-content-type-options"].trim().toLowerCase() !== "nosniff") {
    violations.push(`x-content-type-options is "${h["x-content-type-options"]}", not nosniff`);
  }
  const sts = h["strict-transport-security"];
  if (sts) {
    const age = Number((sts.match(/max-age=(\d+)/i) ?? [])[1] ?? 0);
    if (age < 31536000) violations.push(`strict-transport-security max-age is ${age}, below one year`);
  }
  const robots = (h["x-robots-tag"] ?? "").toLowerCase();
  if (env === "production") {
    if (robots.includes("noindex")) violations.push("x-robots-tag: noindex is set on production: search engines would hide the site");
  } else if (!robots.includes("noindex")) {
    violations.push(`x-robots-tag: noindex is missing on ${env}: search engines could list the test site`);
  }
  return { ok: violations.length === 0, violations };
}

/**
 * A built `_headers` file. Without `env` the noindex rule is skipped (the deploy adds it per
 * environment with writeEnvHeaders); with `env` the full deployed-headers rules apply.
 */
export function checkHeadersFile(text, { env } = {}) {
  const headers = parseHeadersFile(text);
  if (env) return checkDeployedHeaders(headers, { env });
  const r = checkDeployedHeaders({ ...headers, "x-robots-tag": "" }, { env: "production" });
  return r;
}

/**
 * Every inline <script> the build emits must have its hash in the CSP, or the live site blocks
 * its own scripts and the app never starts (D189). A header-less local server hides this, so it
 * is checked here, before any upload.
 */
export function checkInlineScriptHashes(outDir, headersText) {
  if (!existsSync(outDir)) return { ok: false, violations: [`no build output at ${outDir}: the CSP hashes could not be checked (D194)`] };
  const needed = inlineScriptHashes(outDir);
  const script = parseCsp(parseHeadersFile(headersText)["content-security-policy"] ?? "").get("script-src") ?? [];
  const have = new Set(script);
  const missing = needed.filter((h) => !have.has(h));
  if (needed.length === 0) {
    return { ok: false, violations: ["no inline script was found in the build: the CSP hashes could not be checked (D189)"] };
  }
  return {
    ok: missing.length === 0,
    violations: missing.length
      ? [`content-security-policy script-src is missing ${missing.length} of ${needed.length} inline-script hashes: the live site would block its own scripts (D189)`]
      : [],
  };
}

/**
 * Cloudflare Pages ignores a `_headers` line over 2,000 characters (the whole line counts) and
 * allows at most 100 rules. The CSP grows with every pinned hash, so this fails before it is cut
 * off (D194; developers.cloudflare.com/pages/configuration/headers/).
 */
export const HEADERS_LINE_LIMIT = 2000;
export function checkHeadersLimits(headersText) {
  const violations = [];
  const lines = headersText.split("\n");
  lines.forEach((line, i) => {
    if (line.length > HEADERS_LINE_LIMIT) {
      violations.push(`_headers line ${i + 1} is ${line.length} characters; Cloudflare allows ${HEADERS_LINE_LIMIT} (D194)`);
    }
  });
  const rules = lines.filter((l) => /^\S/.test(l)).length;
  if (rules > 100) violations.push(`_headers has ${rules} rules; Cloudflare allows 100 (D194)`);
  return { ok: violations.length === 0, violations };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const envAt = args.indexOf("--env");
  const env = envAt === -1 ? undefined : args[envAt + 1];
  const file = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--env") ?? "out/_headers";
  const text = readFileSync(file, "utf8");
  const r = checkHeadersFile(text, env ? { env } : {});
  const inline = checkInlineScriptHashes(path.dirname(path.resolve(file)), text);
  const violations = [...r.violations, ...inline.violations, ...checkHeadersLimits(text).violations];
  if (violations.length) {
    for (const v of violations) console.error(`headers: ${v}`);
    process.exit(1);
  }
  console.log(`ok: ${file} carries every security header${env ? ` for ${env}` : ""}`);
}
