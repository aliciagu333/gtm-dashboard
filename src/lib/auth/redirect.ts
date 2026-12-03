/**
 * Safe return-to path (DB-55, SEC-12). A `next` value is kept only if it is a relative,
 * same-origin in-app path starting with a single "/"; anything that could leave the origin
 * (protocol-relative "//", a "\\" that browsers normalise to "/", an absolute URL, a
 * javascript: URI, an encoded "%2F%2F"…) falls back to "/". No open redirect, ever.
 */
export function safeNext(next: string | null | undefined): string {
  if (!next) return "/";

  let s: string;
  try {
    s = decodeURIComponent(String(next));
  } catch {
    return "/"; // malformed percent-encoding
  }
  s = s.trim();

  if (!s.startsWith("/")) return "/"; // must be relative to our origin
  if (s.startsWith("//") || s.startsWith("/\\")) return "/"; // protocol-relative / backslash trick
  if (s.includes("\\")) return "/"; // backslashes can normalise to "/"
  if (/[\u0000-\u001f\u007f]/.test(s)) return "/"; // control characters

  try {
    const base = "https://app.invalid";
    const u = new URL(s, base);
    if (u.origin !== base) return "/"; // resolved off-origin
    return u.pathname + u.search + u.hash;
  } catch {
    return "/";
  }
}
