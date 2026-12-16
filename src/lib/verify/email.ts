/**
 * In-house email verification at $0 (BP-06, F-S2-09, D118). No paid verifier, no server.
 *
 * An address is "valid" only when ALL of these hold:
 *   1. its syntax is sound,
 *   2. its domain is not a disposable-mail domain,
 *   3. its domain has mail servers (MX), looked up through BP-03e's DNS-over-HTTPS helper,
 *   4. the exact address appears on a logged public page (sources row in this workspace,
 *      outcome ok, not flagged as an injection attempt) or in the founder's own Gmail history.
 * Bad syntax, a disposable domain or no MX -> "invalid". Everything else -> "unverified".
 * A DNS failure is never a pass: "unverified" with "Couldn't check right now" (BR-10).
 * Role addresses (info@, sales@ ...) are flagged, not refused.
 *
 * Tests pass a recorded DohTransport and a gmailHistory stub, so the check is deterministic.
 */
import type { Db } from "../db/open";
import { dohLookup, parseMx, type DohTransport } from "../mail/dns";
import { normalizeEmail } from "../suppression/hash";

export type EmailStatus = "unverified" | "valid" | "invalid" | "founder_confirmed";
export type CheckStatus = "valid" | "unverified" | "invalid";
export type VerifiedVia = "published_source" | "gmail_history";

export interface EmailCheck {
  status: CheckStatus;
  /** Plain-language reason, shown to the founder. */
  reason: string;
  via: VerifiedVia | null;
  roleAddress: boolean;
}

export interface EmailVerifierOptions {
  doh: DohTransport;
  /** True when the founder's own Gmail has mail to or from this address. */
  gmailHistory?: (email: string) => Promise<boolean>;
}

export interface EmailVerifier {
  check(db: Db, ws: string, email: string): Promise<EmailCheck>;
}

export const REASONS = {
  syntax: "This doesn't look like an email address",
  disposable: "This is a throwaway email service",
  noMx: "This domain doesn't receive email",
  dnsDown: "Couldn't check right now",
  notFound: "We couldn't find this address on a public page or in your Gmail",
  published: "Found on a public page",
  gmail: "Found in your Gmail",
} as const;

/** A small bundled list of throwaway-mail domains (no download, no vendor). */
export const DISPOSABLE_DOMAINS: readonly string[] = [
  "mailinator.com",
  "guerrillamail.com",
  "guerrillamail.net",
  "sharklasers.com",
  "10minutemail.com",
  "temp-mail.org",
  "tempmail.com",
  "trashmail.com",
  "yopmail.com",
  "getnada.com",
  "dispostable.com",
  "maildrop.cc",
  "throwawaymail.com",
  "fakeinbox.com",
  "mailnesia.com",
  "mintemail.com",
  "spamgourmet.com",
  "mohmal.com",
  "emailondeck.com",
  "tempail.com",
];

/** Local parts that reach a team or a function, not a person. */
export const ROLE_LOCAL_PARTS: readonly string[] = [
  "info",
  "sales",
  "support",
  "hello",
  "contact",
  "admin",
  "office",
  "team",
  "help",
  "marketing",
  "billing",
  "accounts",
  "finance",
  "hr",
  "jobs",
  "careers",
  "press",
  "media",
  "noreply",
  "no-reply",
  "postmaster",
  "webmaster",
  "enquiries",
  "inquiries",
];

const DISPOSABLE = new Set(DISPOSABLE_DOMAINS);
const ROLES = new Set(ROLE_LOCAL_PARTS);

/** Only these two statuses may ever be queued (AT10): risky / unknown / anything else never. */
export function isQueueable(status: EmailStatus | CheckStatus): boolean {
  return status === "valid" || status === "founder_confirmed";
}

const LOCAL_RE = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL_RE = /^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/;

/** Splits a syntactically sound address into lower-case parts, or null. */
export function parseAddress(raw: string): { local: string; domain: string; email: string } | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim();
  if (email.length === 0 || email.length > 254) return null;
  const at = email.indexOf("@");
  if (at <= 0 || at !== email.lastIndexOf("@")) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1).toLowerCase();
  if (local.length > 64 || !LOCAL_RE.test(local)) return null;
  const labels = domain.split(".");
  if (labels.length < 2 || !labels.every((l) => LABEL_RE.test(l))) return null;
  if (!/^[a-z]{2,}$/.test(labels[labels.length - 1])) return null;
  return { local: local.toLowerCase(), domain, email: normalizeEmail(email) };
}

function isDisposable(domain: string): boolean {
  if (DISPOSABLE.has(domain)) return true;
  // Subdomains of a throwaway service are throwaway too.
  for (const d of DISPOSABLE) if (domain.endsWith(`.${d}`)) return true;
  return false;
}

function isRole(local: string): boolean {
  return ROLES.has(local.split("+")[0]);
}

const ADDR_CHAR = /[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]/;
const DOMAIN_CHAR = /[A-Za-z0-9-]/;

/** True when `email` occurs in `text` as a whole address, not as part of a longer one. */
export function containsExactAddress(text: string, email: string): boolean {
  const hay = text.toLowerCase();
  let from = 0;
  for (;;) {
    const i = hay.indexOf(email, from);
    if (i < 0) return false;
    const before = i > 0 ? hay[i - 1] : "";
    const end = i + email.length;
    const after = hay[end] ?? "";
    const afterNext = hay[end + 1] ?? "";
    const okBefore = before === "" || !ADDR_CHAR.test(before);
    // A trailing "." ends a sentence; ".x" would continue the domain.
    const okAfter = after === "" || (!DOMAIN_CHAR.test(after) && !(after === "." && DOMAIN_CHAR.test(afterNext)) && after !== "@");
    if (okBefore && okAfter) return true;
    from = i + 1;
  }
}

async function onPublishedSource(db: Db, ws: string, email: string): Promise<boolean> {
  const like = `%${email.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const r = await db.query<{ t: string }>(
    `select snapshot_text as t from sources
      where workspace_id = $1 and outcome = 'ok' and not injection_suspected
        and snapshot_text is not null and snapshot_text ilike $2`,
    [ws, like],
  );
  return r.rows.some((row) => containsExactAddress(row.t, email));
}

export function createEmailVerifier(opts: EmailVerifierOptions): EmailVerifier {
  return {
    async check(db, ws, raw) {
      const parsed = parseAddress(raw);
      if (!parsed) return { status: "invalid", reason: REASONS.syntax, via: null, roleAddress: false };
      const roleAddress = isRole(parsed.local);
      const out = (status: CheckStatus, reason: string, via: VerifiedVia | null = null): EmailCheck => ({ status, reason, via, roleAddress });
      if (isDisposable(parsed.domain)) return out("invalid", REASONS.disposable);
      const mx = await dohLookup(opts.doh, parsed.domain, "MX");
      if (!mx.ok) return out("unverified", REASONS.dnsDown);
      if (parseMx(mx.answers).length === 0) return out("invalid", REASONS.noMx);
      if (await onPublishedSource(db, ws, parsed.email)) return out("valid", REASONS.published, "published_source");
      if (opts.gmailHistory) {
        let seen = false;
        try {
          seen = await opts.gmailHistory(parsed.email);
        } catch {
          return out("unverified", REASONS.dnsDown);
        }
        if (seen) return out("valid", REASONS.gmail, "gmail_history");
      }
      return out("unverified", REASONS.notFound);
    },
  };
}
