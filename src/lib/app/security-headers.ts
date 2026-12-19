/**
 * Security headers and CSP (SEC-11, SEC-29, SEC-50; ARCHITECTURE_V2_INTEGRITY §7).
 * The static site may connect only to itself, Anthropic, Google sign-in/APIs and
 * dns.google. script-src is self-only (plus build-time SHA-256 hashes of Next's inline
 * bootstrap scripts; a static site cannot issue per-request nonces, SEC-11). No
 * unsafe-inline and no JS unsafe-eval in script-src (only 'wasm-unsafe-eval', which the
 * browser-held database needs, D191); object-src none; base-uri self; frame-ancestors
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
  // D591 (BP-26): Outlook. MSAL's popup sign-in (src/lib/auth/microsoft.ts) and the Outlook
  // adapter (src/lib/mail/outlook.ts) only; exactly these two hosts, no wildcard.
  "https://login.microsoftonline.com",
  "https://graph.microsoft.com",
];

/** The one Google sign-in script (Google Identity Services, token model; D257). */
export const GIS_SCRIPT = "https://accounts.google.com/gsi/client";

export interface CspOptions {
  scriptHashes?: string[];
  trustedTypes?: boolean;
}

export function cspDirectives(opts: CspOptions = {}): Record<string, string[]> {
  const { scriptHashes = [], trustedTypes = true } = opts;
  const d: Record<string, string[]> = {
    "default-src": ["'self'"],
    // 'wasm-unsafe-eval' is NOT 'unsafe-eval': it allows WebAssembly compilation and nothing
    // else, and the founder's database (PGlite, a Postgres compiled to WebAssembly) cannot open
    // without it. Without it the live site loads and then never opens any data (D191). JS eval,
    // new Function and inline scripts stay blocked.
    // Google Picker (BP-32, D652, SEC-50): the one off-site script host, used only by the sharing
    // module to let a member open the shared workspace folder with the drive.file scope.
    // Google sign-in (D257): exactly the Google Identity Services script, its style sheet and its
    // frame path, as Google's CSP guide lists them. A path, not the whole accounts.google.com host.
    "script-src": ["'self'", "'wasm-unsafe-eval'", "https://apis.google.com", GIS_SCRIPT, ...scriptHashes.map((h) => `'${h}'`)],
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://accounts.google.com/gsi/style"],
    "font-src": ["'self'", "https://fonts.gstatic.com"],
    "img-src": ["'self'", "data:"],
    "connect-src": CONNECT_SRC,
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "frame-ancestors": ["'none'"],
    "form-action": ["'self'"],
    // Google Picker's dialog is a docs.google.com frame (BP-32, D652); nothing else may be framed.
    "frame-src": ["https://docs.google.com", "https://accounts.google.com/gsi/"],
    // Workers (the service worker) only from this site. No blob: — the database runs on the page,
    // and a blob worker would run code outside script-src (D191).
    "worker-src": ["'self'"],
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
