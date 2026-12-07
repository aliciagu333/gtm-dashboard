/**
 * LinkedIn denylist and host normalisation (GC-G1, AI-44, DATA_MODEL §3b `sources.host`).
 * Hosts are read through the WHATWG URL parser, which applies IDNA/UTS-46 mapping (full-width
 * letters, case) and punycode, so a look-alike spelling of linkedin.com is caught the same way
 * the browser would resolve it. The check runs on every URL before a fetch, on the final URL a
 * fetch reports after redirects, and on every search result.
 */

/** Registrable domains whose pages, and anything derived from them, never enter the product. */
export const BLOCKED_DOMAINS: readonly string[] = ["linkedin.com", "lnkd.in"];

// Common two-label public suffixes. Without the full Public Suffix List, a host under one of
// these keeps three labels (acme.co.uk), so two companies on the same suffix never share a host.
const TWO_LABEL_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "ltd.uk", "plc.uk", "me.uk",
  "com.au", "net.au", "org.au", "co.nz", "org.nz", "co.jp", "or.jp", "ne.jp",
  "co.in", "net.in", "org.in", "co.za", "com.br", "com.mx", "com.ar", "com.cn",
  "com.sg", "com.hk", "com.tr", "com.tw", "co.kr", "co.il", "com.my", "co.id",
]);

/** The normalised hostname of an http(s) URL (lower-case, punycode, no trailing dot), or null. */
export function hostnameOf(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const h = u.hostname.toLowerCase().replace(/\.+$/, "");
  return h === "" ? null : h;
}

/** The registrable domain (e.g. "example.com", "acme.co.uk") of an http(s) URL, or null. */
export function hostOf(url: string): string | null {
  const h = hostnameOf(url);
  if (h === null) return null;
  if (/^[0-9.]+$/.test(h) || h.includes(":")) return h; // an IP address is its own host
  const labels = h.split(".");
  if (labels.length <= 2) return h;
  const lastTwo = labels.slice(-2).join(".");
  return TWO_LABEL_SUFFIXES.has(lastTwo) ? labels.slice(-3).join(".") : lastTwo;
}

/** True when the URL is on a blocked domain or any subdomain of one, or is not a valid http(s) URL. */
export function isBlockedUrl(url: string): boolean {
  const h = hostnameOf(url);
  if (h === null) return true;
  return BLOCKED_DOMAINS.some((d) => h === d || h.endsWith(`.${d}`));
}
