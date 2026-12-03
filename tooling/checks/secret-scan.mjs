// SEC-20/SEC-21/SEC-52: detect committed secrets and secret-named public env vars.
// Patterns are written so the checker never matches its own source.
import { walk, read, lineOf, result } from "./_util.mjs";

const SECRET_PATTERNS = [
  { name: "Anthropic API key", re: /sk-ant-[0-9A-Za-z_-]{20,}/g },
  { name: "Google API key", re: /AIza[0-9A-Za-z_-]{35}/g },
  { name: "Google OAuth client secret", re: /GOCSPX-[0-9A-Za-z_-]{20,}/g },
  { name: "service_role JWT claim", re: /"role"\s*:\s*"service_role"/g },
  { name: "private key block", re: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g },
];

const TEXT_EXTS = [
  ".ts", ".tsx", ".mts", ".js", ".mjs", ".cjs", ".json", ".css",
  ".html", ".yml", ".yaml", ".txt", ".sql", ".example",
];

/** Return the list of secret matches in a string. */
export function scanText(text) {
  const hits = [];
  for (const { name, re } of SECRET_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) hits.push({ name, match: m[0], index: m.index });
  }
  return hits;
}

export function scanSecrets({ paths }) {
  const violations = [];
  for (const file of walk(paths, { exts: TEXT_EXTS })) {
    const text = read(file);
    for (const hit of scanText(text)) {
      violations.push(`${file}:${lineOf(text, hit.index)}: possible ${hit.name}`);
    }
  }
  return result(violations);
}

/** SEC-21: a NEXT_PUBLIC_ variable named like a secret is inlined into the bundle. */
export function scanPublicEnvNames(names) {
  const bad = /^NEXT_PUBLIC_.*(KEY|SECRET|TOKEN|PASSWORD|PRIVATE)/i;
  const allow = new Set(["NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID"]); // a public id, not a secret
  const violations = [];
  for (const n of names) {
    if (bad.test(n) && !allow.has(n)) {
      violations.push(`${n}: NEXT_PUBLIC_ variable is named like a secret`);
    }
  }
  return result(violations);
}

if (import.meta.main) {
  const { runCli } = await import("./_util.mjs");
  runCli((argv) => scanSecrets({ paths: argv }));
}
