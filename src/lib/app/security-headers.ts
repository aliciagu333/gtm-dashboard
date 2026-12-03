/**
 * Security headers and CSP (SEC-11, SEC-29, SEC-50; ARCHITECTURE_V2_INTEGRITY §7).
 * The static site may connect only to itself, Anthropic, Google sign-in/APIs and
 * dns.google. script-src is self-only (plus build-time SHA-256 hashes of Next's inline
 * bootstrap scripts; a static site cannot issue per-request nonces, SEC-11). No
 * unsafe-inline/unsafe-eval in script-src; object-src none; base-uri self; frame-ancestors
 * none; Trusted Types. Fonts come from Google Fonts as tokens.css loads them (style/font
 * only); offline the site falls back to the system font stack.
 */
export const CONNECT_SRC: string[] = [
  "'self'",
  "https://api.anthropic.com",
  "https://accounts.google.com",
  "https://apis.google.com",
  "https://oauth2.googleapis.com",
  "https://www.googleapis.com",
  "https://dns.google",
];

export interface CspOptions {
  scriptHashes?: string[];
  trustedTypes?: boolean;
}

export function cspDirectives(opts: CspOptions = {}): Record<string, string[]> {
  const { scriptHashes = [], trustedTypes = true } = opts;
  const d: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", ...scriptHashes.map((h) => `'${h}'`)],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "font-src": ["'self'", "https://fonts.gstatic.com"],
    "img-src": ["'self'", "data:"],
    "connect-src": CONNECT_SRC,
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "frame-ancestors": ["'none'"],
    "form-action": ["'self'"],
    "frame-src": ["'none'"],
  };
  if (trustedTypes) d["require-trusted-types-for"] = ["'script'"];
  return d;
}

export function cspString(opts: CspOptions = {}): string {
  const d = cspDirectives(opts);
  return Object.entries(d)
    .map(([k, v]) => `${k} ${v.join(" ")}`)
    .join("; ");
}

/**
 * The host security-headers file (Cloudflare Pages `public/_headers` format). The build
 * (tooling/csp-inject.mjs) rewrites the CSP line with the computed inline-script hashes;
 * the committed file carries the directives and the standard headers (SEC-29).
 */
export function headersFile(opts: CspOptions = {}): string {
  return [
    "/*",
    `  Content-Security-Policy: ${cspString(opts)}`,
    "  Strict-Transport-Security: max-age=63072000; includeSubDomains; preload",
    "  X-Content-Type-Options: nosniff",
    "  X-Frame-Options: DENY",
    "  Referrer-Policy: no-referrer",
    "  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), browsing-topics=()",
    "",
  ].join("\n");
}
