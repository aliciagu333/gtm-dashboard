// BP-09b test helpers: a stubbed `wrangler` runner, a fake Cloudflare Pages API and a temp
// static-export folder. Nothing here talks to the network; the live deploy gates are re-run
// by hand when needs-alicia issue #19 closes (D420).
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ROOT } from "./helpers";

export interface WranglerCall {
  args: string[];
  env: Record<string, string | undefined>;
}

/** A stubbed `wrangler`: records every call; `pages project list` answers with `projects`. */
export function stubWrangler(projects: string[] = [], opts: { failOn?: RegExp } = {}) {
  const calls: WranglerCall[] = [];
  const run = async (args: string[], env: Record<string, string | undefined> = {}) => {
    calls.push({ args: [...args], env: { ...env } });
    const line = args.join(" ");
    if (opts.failOn && opts.failOn.exec(line)) return { code: 1, stdout: "", stderr: "Upload failed: network error" };
    if (/^pages project list/.exec(line)) {
      return { code: 0, stdout: JSON.stringify(projects.map((name) => ({ name, "Project Name": name }))), stderr: "" };
    }
    if (/^pages project create (\S+)/.exec(line)) {
      projects.push(line.match(/^pages project create (\S+)/)![1]);
      return { code: 0, stdout: "Successfully created the project", stderr: "" };
    }
    if (/^pages deploy/.exec(line)) return { code: 0, stdout: "Deployment complete! https://abc123.example.pages.dev", stderr: "" };
    return { code: 0, stdout: "", stderr: "" };
  };
  return { run, calls, projects };
}

export interface FakeDeployment {
  id: string;
  created_on: string;
  environment: "production" | "preview";
  latest_stage: { name: string; status: "success" | "failure" | "active" | "canceled" };
  is_current?: boolean;
}

/** A fake Cloudflare Pages deployments API (list + rollback), recording every call. */
export function fakePagesApi(deployments: FakeDeployment[]) {
  const calls: string[] = [];
  let current = deployments.find((d) => d.is_current)?.id ?? null;
  return {
    calls,
    get current() {
      return current;
    },
    async listDeployments(project: string) {
      calls.push(`list ${project}`);
      return deployments.map((d) => ({ ...d, is_current: d.id === current }));
    },
    async rollbackTo(project: string, id: string) {
      calls.push(`rollback ${project} ${id}`);
      current = id;
      return { id };
    },
  };
}

/** A temp `out/` folder holding the given build identity, _headers and an index page. */
export function fakeOut(opts: {
  appEnv: "staging" | "production" | "development";
  siteOrigin: string;
  googleOAuthClientId: string;
  headers?: string;
  version?: string;
}): string {
  const dir = mkdtempSync(path.join(tmpdir(), "gtm-out-"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, "build-info.json"),
    JSON.stringify({
      appEnv: opts.appEnv,
      siteOrigin: opts.siteOrigin,
      googleOAuthClientId: opts.googleOAuthClientId,
      version: opts.version ?? "0.0.0-test",
    }),
  );
  writeFileSync(path.join(dir, "_headers"), opts.headers ?? readFileSync(path.join(ROOT, "public", "_headers"), "utf8"));
  writeFileSync(path.join(dir, "index.html"), "<!doctype html><title>GTM</title>");
  return dir;
}

export const PROD_ORIGIN = "https://gtm-dashboard-df4.pages.dev";
export const STAGING_ORIGIN = "https://gtm-dashboard-staging.pages.dev";
export const STAGING_CLIENT = "STAGING_GOOGLE_OAUTH_CLIENT_ID.apps.googleusercontent.com";
