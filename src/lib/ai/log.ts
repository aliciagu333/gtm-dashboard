/**
 * Structured, masked log entries (SEC-34, EM-29, bug SEC-52). Everything that reaches the
 * diagnostics log goes through maskLogEntry first: secrets are redacted, emails are replaced
 * with a "[person]" placeholder (the run log keeps the hash; a log line keeps nothing), and
 * CR/LF are flattened to spaces so a forged value can never inject a second log line
 * (CWE-117). This is synchronous: logging must never await.
 */
import { redactSecrets } from "../diagnostics/redact";

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
// CR, LF and the Unicode line separators U+2028/U+2029 (built from a string so the source
// file contains no raw line terminator inside a regex literal).
const NEWLINES_RE = new RegExp("[\\r\\n\\u2028\\u2029]+", "g");

function scrubString(s: string): string {
  return s.replace(EMAIL_RE, "[person]").replace(NEWLINES_RE, " ");
}

function scrub(value: unknown): unknown {
  if (typeof value === "string") return scrubString(value);
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = scrub(v);
    return out;
  }
  return value;
}

export interface LogEntry {
  code: string;
  correlationId?: string;
  context?: Record<string, unknown>;
}

/** Mask a log entry: redact secrets, replace emails, strip newlines. Pure and synchronous. */
export function maskLogEntry<T extends LogEntry>(entry: T): T {
  return scrub(redactSecrets(entry)) as T;
}
