/**
 * Company domains (F-S2-13, AI-42): the same normalized domain is the same company. A domain
 * is read through the WHATWG URL parser (case, punycode, trailing dot) and cut to its
 * registrable domain, so "https://www.Acme.example/about" and "acme.example." are one key and
 * "app.acme.co.uk" is "acme.co.uk". Anything that is not a host (spaces, quotes) is refused.
 */
import { hostOf } from "./denylist";

/** The registrable domain of a domain or URL as typed, or null when it isn't one. */
export function normalizeDomain(input: string): string | null {
  const raw = input.trim();
  if (raw === "" || raw.length > 2048 || /\s/.test(raw)) return null;
  const url = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  const host = hostOf(url);
  if (host === null) return null;
  if (!/^[a-z0-9][a-z0-9.-]*\.[a-z0-9-]+$/.test(host)) return null;
  return host;
}

/** The domain part of an email address (lower-case, trimmed), or null. */
export function emailDomain(email: string): string | null {
  const at = email.trim().lastIndexOf("@");
  return at > 0 ? normalizeDomain(email.trim().slice(at + 1)) : null;
}
