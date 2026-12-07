/**
 * The website address a founder pastes in setup step 2. A bare domain is read as https. Before
 * anything is fetched, an address that is not a public website (a private, local or link-local
 * host, a non-standard port, embedded credentials) is refused, and so is LinkedIn (no
 * LinkedIn-derived data). Pure: no network, no DNS.
 */

export type SiteUrlRefusal = "invalid" | "private" | "linkedin";
export type SiteUrlCheck = { ok: true; url: string } | { ok: false; reason: SiteUrlRefusal; message: string };

export const SITE_URL_MESSAGES: Record<SiteUrlRefusal, string> = {
  invalid: "Enter your website's address, like example.com.",
  private: "That address isn't a public website. Use the address people visit, like example.com.",
  linkedin: "LinkedIn pages can't be read here. Use your own website's address.",
};

const refuse = (reason: SiteUrlRefusal): SiteUrlCheck => ({ ok: false, reason, message: SITE_URL_MESSAGES[reason] });

const LOCAL_SUFFIXES = ["localhost", "local", "internal", "lan", "home.arpa", "intranet", "corp", "localdomain"];
const LINKEDIN = ["linkedin.com", "lnkd.in"];

const under = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

/** True for an IPv4 address in a private, loopback, link-local, shared, reserved or multicast range. */
function privateIpv4(host: string): boolean {
  const p = host.split(".").map(Number);
  const [a, b] = p;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && p[2] === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;
const TLD = /^([a-z]{2,63}|xn--[a-z0-9-]{1,59})$/;

export function checkSiteUrl(raw: string): SiteUrlCheck {
  const input = (raw ?? "").trim();
  if (!input || /\s/.test(input)) return refuse("invalid");
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(input) || /^[a-z][a-z0-9+.-]*:(?!\d)/i.test(input);
  let u: URL;
  try {
    u = new URL(hasScheme ? input : `https://${input}`);
  } catch {
    return refuse("invalid");
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return refuse("invalid");
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return refuse("invalid");
  if (LINKEDIN.some((d) => under(host, d))) return refuse("linkedin");
  if (u.username || u.password || u.port) return refuse("private");
  if (host.startsWith("[")) return refuse("private"); // an IPv6 literal is never a founder's public site
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return privateIpv4(host) ? refuse("private") : { ok: true, url: u.href };
  if (LOCAL_SUFFIXES.some((d) => under(host, d))) return refuse("private");
  const labels = host.split(".");
  if (labels.length < 2) return hasScheme ? refuse("private") : refuse("invalid");
  if (!labels.every((l) => LABEL.test(l)) || !TLD.test(labels[labels.length - 1])) return refuse("invalid");
  return { ok: true, url: u.href };
}
