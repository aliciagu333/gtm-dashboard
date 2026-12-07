// BP-09b deploy (D420, D421, D422; SEC-27, SEC-51, CC-28). Called by .github/workflows/deploy.yml,
// which ci.yml calls only after verify and every e2e engine passed on a push to main.
// Before any upload it re-checks, in order:
//   1. the trigger: only a push to refs/heads/main deploys (never a PR, a branch or a manual run);
//   2. the Cloudflare secrets: absent -> skip cleanly, running nothing (needs-alicia #19);
//   3. the build identity in out/build-info.json: environment, address and Google OAuth client
//      must match the target, so a wrong client never ships (staging can never carry production's);
//   4. out/_headers: every security header, and a CSP connect-src inside the allowlist.
// Then it creates the Direct Upload Pages project if missing (`--production-branch main`) and
// uploads with the pinned wrangler. The token reaches wrangler only through its environment.
// A failed upload changes nothing: Cloudflare keeps serving the previous deployment.
// CLI: node tooling/ops/deploy.mjs --env staging|production [--out out] [--before <sha>]
//      [--summary <file>] [--output <file>]
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { spawn, execFileSync } from "node:child_process";
import path from "node:path";
import { PAGES_PROJECTS, STAGING_SITE_ORIGIN } from "./projects.mjs";
import { checkHeadersFile } from "./check-headers.mjs";
import { writeEnvHeaders } from "../headers-env.mjs";
import { PRODUCTION_IDENTITY } from "../../src/lib/env.ts";

export { PAGES_PROJECTS };

export const SITE_ORIGINS = Object.freeze({
  staging: STAGING_SITE_ORIGIN,
  production: PRODUCTION_IDENTITY.siteOrigin,
});

function identityProblem(env, info) {
  if (!info || typeof info !== "object") return "the build has no build-info.json: its environment, address and Google client are unknown";
  if (info.appEnv !== env) return `this build is for the ${info.appEnv || "unknown"} environment, not ${env}`;
  if (info.siteOrigin !== SITE_ORIGINS[env]) return `this build expects the address ${info.siteOrigin}, but ${env} lives at ${SITE_ORIGINS[env]}`;
  const id = String(info.googleOAuthClientId ?? "");
  if (!id) return "this build has no Google OAuth client id";
  if (env === "production" && id !== PRODUCTION_IDENTITY.googleOAuthClientId) {
    return "this production build does not use the production Google OAuth client id (src/lib/env.ts)";
  }
  if (env !== "production" && id === PRODUCTION_IDENTITY.googleOAuthClientId) {
    return `this ${env} build carries the production Google OAuth client id; ${env} must use its own client`;
  }
  return null;
}

function projectNames(stdout) {
  try {
    const rows = JSON.parse(stdout);
    if (Array.isArray(rows)) return rows.map((r) => r?.["Project Name"] ?? r?.name).filter(Boolean);
  } catch {
    // fall through to the table output
  }
  return [...String(stdout).matchAll(/[│|]\s*([a-z0-9][a-z0-9-]*)\s*[│|]/g)].map((m) => m[1]);
}

/**
 * Deploy one environment. Returns { ok, skipped, message, summary?, url?, project }.
 * `run(args, env)` runs wrangler and resolves { code, stdout, stderr }.
 */
export async function deploy({ env, outDir, secrets, git, run, statusChanged = false }) {
  const project = PAGES_PROJECTS[env];
  const refuse = (message) => ({ ok: false, skipped: false, project, message });
  if (!project) return refuse(`Unknown environment "${env}": use staging or production.`);

  if (git?.ref !== "refs/heads/main" || git?.event !== "push" || !git?.sha) {
    return refuse(
      `Nothing deployed: only a push to main that passed CI can deploy ${env} (this run is ${git?.event ?? "?"} on ${git?.ref ?? "?"}).`,
    );
  }
  if (git.mainHead && git.mainHead !== git.sha) {
    return {
      ok: true,
      skipped: true,
      project,
      reason: `main has moved on to ${git.mainHead.slice(0, 7)}; that run deploys it, so this older commit is not deployed over it.`,
    };
  }
  if (!secrets?.token || !secrets?.accountId) {
    return {
      ok: true,
      skipped: true,
      project,
      reason: "The Cloudflare secrets are not set yet (needs-alicia #19): nothing was deployed and nothing was run.",
    };
  }

  let info = null;
  try {
    info = JSON.parse(readFileSync(path.join(outDir, "build-info.json"), "utf8"));
  } catch {
    info = null;
  }
  const problem = identityProblem(env, info);
  if (problem) return refuse(`Nothing deployed: ${problem}. The site keeps its current build.`);

  const headersPath = path.join(outDir, "_headers");
  if (!existsSync(headersPath)) return refuse("Nothing deployed: the build has no _headers file, so the site would ship without its security headers.");
  const hdr = checkHeadersFile(readFileSync(headersPath, "utf8"));
  if (!hdr.ok) return refuse(`Nothing deployed: the build's security headers are wrong: ${hdr.violations.join("; ")}.`);
  writeEnvHeaders({ outDir, appEnv: env }); // staging gets noindex if the build step did not add it

  const wenv = {
    CLOUDFLARE_API_TOKEN: secrets.token,
    CLOUDFLARE_ACCOUNT_ID: secrets.accountId,
    WRANGLER_SEND_METRICS: "false",
  };
  const list = await run(["pages", "project", "list", "--json"], wenv);
  if (list.code !== 0) return refuse(`Nothing deployed: could not list the Cloudflare Pages projects (${list.stderr.trim() || "no details"}).`);
  const exists = projectNames(list.stdout).includes(project);
  if (!exists) {
    const created = await run(["pages", "project", "create", project, "--production-branch", "main"], wenv);
    if (created.code !== 0) return refuse(`Nothing deployed: could not create the Pages project ${project} (${created.stderr.trim() || "no details"}).`);
  }

  const sha7 = git.sha.slice(0, 7);
  const up = await run(
    ["pages", "deploy", outDir, "--project-name", project, "--branch", "main", "--commit-hash", git.sha, "--commit-dirty=false"],
    wenv,
  );
  if (up.code !== 0) {
    return refuse(
      `The upload of ${sha7} to ${project} failed (${up.stderr.trim() || "no details"}). Nothing changed: the previous deployment is still serving.`,
    );
  }
  const url = (String(up.stdout).match(/https:\/\/[^\s)]+\.pages\.dev\S*/) ?? [])[0];

  const lines = [`Deployed ${env} from main at ${sha7} (version ${info.version ?? sha7}) to ${SITE_ORIGINS[env]}.`];
  if (env === "production" && !exists) {
    lines.push(
      `This is the first production deploy: open ${SITE_ORIGINS.production}, sign in with Google and check the address bar and the sign-in screen name before telling founders.`,
    );
  }
  if (statusChanged) {
    let st = null;
    try {
      st = JSON.parse(readFileSync(path.join(outDir, "status.json"), "utf8"));
    } catch {
      st = null;
    }
    lines.push(
      st
        ? `status.json changed in this deploy: sending is now "${st.sending}"${st.message ? ` with the message "${st.message}"` : ""}.`
        : "status.json changed in this deploy, but the build has no readable status.json: every send session will refuse to start until it is fixed.",
    );
  }
  return { ok: true, skipped: false, project, url, message: lines[0], summary: lines.join("\n\n") };
}

/** The real runner: the pinned wrangler from node_modules, no shell, secrets only in env. */
export function wranglerRunner(cwd = process.cwd()) {
  const bin = path.join(cwd, "node_modules", ".bin", "wrangler");
  return (args, env) =>
    new Promise((resolve) => {
      const child = spawn(bin, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (d) => {
        stdout += d;
        process.stdout.write(d);
      });
      child.stderr.on("data", (d) => {
        stderr += d;
        process.stderr.write(d);
      });
      child.on("error", (e) => resolve({ code: 1, stdout, stderr: `${stderr}${e.message}` }));
      child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    });
}

/** Did public/status.json change between `before` and `sha`? Unknown counts as changed. */
function statusChangedSince(before, sha) {
  if (!before || /^0+$/.test(before)) return true;
  try {
    execFileSync("git", ["diff", "--quiet", before, sha, "--", "public/status.json"]);
    return false;
  } catch {
    return true;
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => {
    const i = args.indexOf(`--${name}`);
    return i === -1 ? dflt : args[i + 1];
  };
  const env = opt("env");
  const outDir = path.resolve(opt("out", "out"));
  const summary = opt("summary", process.env.GITHUB_STEP_SUMMARY);
  const output = opt("output", process.env.GITHUB_OUTPUT);
  const git = {
    ref: process.env.GITHUB_REF,
    event: process.env.GITHUB_EVENT_NAME,
    sha: process.env.GITHUB_SHA,
    mainHead: process.env.MAIN_HEAD || undefined,
  };
  const r = await deploy({
    env,
    outDir,
    secrets: { token: process.env.CLOUDFLARE_API_TOKEN ?? "", accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? "" },
    git,
    run: wranglerRunner(),
    statusChanged: statusChangedSince(opt("before"), git.sha),
  });
  const text = r.skipped ? `Deploy ${env} skipped. ${r.reason}` : r.ok ? r.summary : `Deploy ${env} FAILED. ${r.message}`;
  if (summary) appendFileSync(summary, `### Deploy ${env}\n\n${text}\n\n`);
  if (output) appendFileSync(output, `skipped=${r.skipped ? "true" : "false"}\nurl=${r.url ?? ""}\n`);
  if (!r.ok) {
    console.error(`::error title=Deploy ${env}::${r.message}`);
    process.exit(1);
  }
  if (r.skipped) console.log(`::notice title=Deploy ${env} skipped::${r.reason}`);
  console.log(text);
}
