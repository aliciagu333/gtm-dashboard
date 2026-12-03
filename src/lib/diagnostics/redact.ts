/**
 * Redact secrets before anything is logged, stored in diagnostics, or put in a backup
 * (SEC-52, GC-G4). Google access tokens (`ya29.…`) and Anthropic keys (`sk-ant-…`) never
 * leave memory; any field that could carry one is blanked, and token-shaped substrings in
 * free text are scrubbed. The input is deep-cloned; the original is not mutated.
 */
const TOKEN_RE = /ya29\.[A-Za-z0-9._-]+/g;
const KEY_RE = /sk-ant-[A-Za-z0-9._-]+/g;

const SECRET_KEYS = new Set([
  "accesstoken",
  "access_token",
  "token",
  "id_token",
  "refresh_token",
  "apikey",
  "api_key",
  "anthropickey",
  "bearer",
  "authorization",
]);

const REDACTED = "[redacted]";

export function redactSecrets(input: unknown): unknown {
  if (typeof input === "string") {
    return input.replace(TOKEN_RE, REDACTED).replace(KEY_RE, REDACTED);
  }
  if (Array.isArray(input)) return input.map(redactSecrets);
  if (input && typeof input === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input)) {
      out[k] = SECRET_KEYS.has(k.toLowerCase()) ? REDACTED : redactSecrets(v);
    }
    return out;
  }
  return input;
}
