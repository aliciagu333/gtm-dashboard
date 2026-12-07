// BP-09b post-build step (D420, D422). Runs after `next build` and tooling/csp-inject.mjs:
//   1. out/_headers gets the per-environment variant: staging, previews and local builds add
//      `X-Robots-Tag: noindex`; production stays exactly the committed headers (plus the CSP
//      hashes csp-inject pinned). public/_headers itself is never touched (SEC-29 asserts it).
//   2. out/build-info.json records which build this is (appEnv, siteOrigin, the public Google
//      OAuth client id, version), so tooling/ops/deploy.mjs can refuse an upload whose identity
//      does not match its target (SEC-27, SEC-51) and open apps can see a new version (UI-94).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const NOINDEX = "  X-Robots-Tag: noindex";

/** Add (idempotently) or leave out the noindex header in outDir/_headers for this environment. */
export function writeEnvHeaders({ outDir, appEnv }) {
  const file = path.join(outDir, "_headers");
  if (!existsSync(file)) return { changed: false, reason: "no _headers in the build" };
  const text = readFileSync(file, "utf8");
  if (appEnv === "production") {
    // Production never carries noindex; strip one if an earlier step left it.
    const cleaned = text.replace(/^\s+X-Robots-Tag:.*\n/gim, "");
    if (cleaned !== text) writeFileSync(file, cleaned);
    return { changed: cleaned !== text };
  }
  if (/^\s+X-Robots-Tag:\s*noindex/im.test(text)) return { changed: false };
  const lines = text.split("\n");
  const start = lines.findIndex((l) => l.trim() === "/*");
  if (start === -1) {
    writeFileSync(file, `${text.replace(/\n*$/, "\n")}/*\n${NOINDEX}\n`);
    return { changed: true };
  }
  // Insert after the last header line of the `/*` rule.
  let end = start + 1;
  while (end < lines.length && /^\s+\S/.test(lines[end])) end++;
  lines.splice(end, 0, NOINDEX);
  writeFileSync(file, lines.join("\n"));
  return { changed: true };
}

/** The identity of this build, from the same NEXT_PUBLIC_ variables the app reads at boot. */
export function buildInfoFromEnv(env = process.env) {
  const sha = env.GITHUB_SHA ? env.GITHUB_SHA.slice(0, 7) : "";
  return {
    appEnv: env.NEXT_PUBLIC_APP_ENV || "development",
    siteOrigin: env.NEXT_PUBLIC_SITE_ORIGIN || "http://localhost:3000",
    googleOAuthClientId: env.NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID || "",
    version: env.NEXT_PUBLIC_APP_VERSION || env.APP_VERSION || sha || "dev",
  };
}

export function writeBuildInfo({ outDir, info }) {
  writeFileSync(path.join(outDir, "build-info.json"), `${JSON.stringify(info, null, 2)}\n`);
}

if (import.meta.main) {
  const root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const outDir = path.join(root, "out");
  if (!existsSync(outDir)) {
    console.error("headers-env: no out/ folder; run next build first");
    process.exit(1);
  }
  const info = buildInfoFromEnv();
  writeBuildInfo({ outDir, info });
  const r = writeEnvHeaders({ outDir, appEnv: info.appEnv });
  console.log(`headers-env: ${info.appEnv} build ${info.version}; out/build-info.json written; out/_headers ${r.changed ? "updated" : "unchanged"}`);
}
