// BP-09b acceptance: the CI deploy pipeline (D420, D421, D422). Deploys start only from a green
// `main` CI run on the same commit, build per environment, refuse a build carrying the wrong
// identity or headers, create the two Direct Upload Pages projects if missing, skip cleanly when
// the Cloudflare secrets are absent (needs-alicia #19), and roll back in one step.
// `wrangler` is stubbed and the Pages API is faked; nothing here touches the network.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { readWorkflow, triggers, jobs, needsOf, ifOf, stripComments } from "../support/workflow";
import { stubWrangler, fakePagesApi, fakeOut, PROD_ORIGIN, STAGING_ORIGIN, STAGING_CLIENT } from "../support/ops";
import { lintWorkflow } from "../../tooling/checks/workflow-lint.mjs";
import { deploy, PAGES_PROJECTS } from "../../tooling/ops/deploy.mjs";
import { rollback } from "../../tooling/ops/rollback.mjs";
import { PRODUCTION_IDENTITY } from "@/lib/env";
import { headersFile } from "@/lib/app/security-headers";

const PROD_CLIENT = PRODUCTION_IDENTITY.googleOAuthClientId;
const SECRETS = { token: "cf-test-token", accountId: "cf-test-account" };
const MAIN = { ref: "refs/heads/main", event: "push", sha: "abc1234def" };

describe("BP-09b deploy pipeline: only a green main CI run deploys (SEC-51, CC-28, D421, D422)", () => {
  // @spec: prompts/BP-09b-static-site-ops.md "Given a merge to `main` Then CI deploys staging; Given a production deploy Then it deploys only from a green `main` run and only CI can deploy; a failing or skipped CI run deploys nothing"
  it("deploy.yml runs only when called by CI, never on its own push, PR or manual trigger", () => {
    const wf = readWorkflow("deploy.yml");
    const on = triggers(wf);
    expect(on).toMatch(/workflow_call/);
    for (const t of ["push", "pull_request", "pull_request_target", "workflow_run", "workflow_dispatch", "schedule"]) {
      expect(on, `deploy.yml must not be triggered by ${t}`).not.toMatch(new RegExp(`(^|\\s)${t}\\b`));
    }
    expect(lintWorkflow(wf, "deploy.yml").ok).toBe(true);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "it starts only from a successful `main` CI run on the same commit"
  it("ci.yml calls the deploy only after verify and every e2e engine passed, only for a push to main", () => {
    const ci = readWorkflow("ci.yml");
    const callers = [...jobs(ci).entries()].filter(([, j]) => (j.search(/uses:\s*\.\/\.github\/workflows\/deploy\.yml/) !== -1));
    expect(callers.length, "exactly one ci.yml job calls deploy.yml").toBe(1);
    const [, job] = callers[0];
    const needs = needsOf(job);
    expect(needs).toContain("verify");
    expect(needs).toContain("e2e");
    const cond = ifOf(job);
    expect(cond).toMatch(/github\.ref\s*==\s*'refs\/heads\/main'/);
    expect(cond).toMatch(/github\.event_name\s*==\s*'push'/);
    // A failing or skipped need must stop the deploy: no status override that runs anyway.
    expect(cond).not.toMatch(/always\(\)|!cancelled\(\)|failure\(\)/);
    expect(lintWorkflow(ci, "ci.yml").ok).toBe(true);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "it does not repeat `verify:full`"
  it("deploy.yml never re-runs verify:full and production waits for staging in the GitHub production environment", () => {
    const wf = readWorkflow("deploy.yml");
    expect(stripComments(wf)).not.toMatch(/verify:full/);
    const all = jobs(wf);
    const staging = [...all.values()].find((j) => (j.search(/^ {4}environment:\s*(name:\s*)?staging\b/m) !== -1) || (j.search(/environment:\s*\n\s+name:\s*staging/) !== -1));
    const prodEntry = [...all.entries()].find(([, j]) => (j.search(/^ {4}environment:\s*(name:\s*)?production\b/m) !== -1) || (j.search(/environment:\s*\n\s+name:\s*production/) !== -1));
    expect(staging, "a job deploys in the staging environment").toBeDefined();
    expect(prodEntry, "a job deploys in the production environment").toBeDefined();
    const stagingId = [...all.entries()].find(([, j]) => j === staging)![0];
    expect(needsOf(prodEntry![1])).toContain(stagingId);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "Deploy with a pinned `wrangler` devDependency (or the Direct Upload API) and any third-party action pinned by commit SHA"
  it("only CI holds deploy rights: wrangler is a pinned devDependency and the workflows pin every action by SHA", () => {
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8"));
    const v = pkg.devDependencies?.wrangler as string | undefined;
    expect(v, "wrangler is a devDependency").toBeDefined();
    expect(v).toMatch(/^\d+\.\d+\.\d+$/); // exact pin, no ^ or ~
    expect(lintWorkflow(readWorkflow("deploy.yml"), "deploy.yml").ok).toBe(true);
  });
});

describe("BP-09b deploy script with wrangler stubbed", () => {
  // @spec: prompts/BP-09b-static-site-ops.md "the deploy job is skipped when the Cloudflare secrets are absent"
  it("skips cleanly, running nothing, when the Cloudflare secrets are absent (#19 not done)", async () => {
    const w = stubWrangler();
    const out = fakeOut({ appEnv: "staging", siteOrigin: STAGING_ORIGIN, googleOAuthClientId: STAGING_CLIENT });
    const r = await deploy({ env: "staging", outDir: out, secrets: { token: "", accountId: "" }, git: MAIN, run: w.run });
    expect(r.skipped).toBe(true);
    expect(r.reason).toMatch(/secret|#19/i);
    expect(w.calls).toEqual([]);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "the pipeline creates the two Pages projects if missing"
  it("creates the Direct Upload Pages projects when missing, then deploys staging to its own project", async () => {
    const w = stubWrangler([]);
    const out = fakeOut({ appEnv: "staging", siteOrigin: STAGING_ORIGIN, googleOAuthClientId: STAGING_CLIENT });
    const r = await deploy({ env: "staging", outDir: out, secrets: SECRETS, git: MAIN, run: w.run });
    expect(r.skipped).toBe(false);
    expect(r.ok).toBe(true);
    const lines = w.calls.map((c) => c.args.join(" "));
    expect(PAGES_PROJECTS.staging).toBe("gtm-dashboard-staging");
    expect(PAGES_PROJECTS.production).toBe("gtm-dashboard");
    expect(lines.some((l) => (l.search(/^pages project create gtm-dashboard-staging\b.*--production-branch[ =]main/) !== -1))).toBe(true);
    const deployLine = lines.find((l) => (l.search(/^pages deploy /) !== -1))!;
    expect(deployLine).toMatch(/--project-name[ =]gtm-dashboard-staging\b/);
    expect(deployLine).toContain(out);
    // The token reaches wrangler only through its environment, never as an argument.
    expect(lines.join("\n")).not.toContain(SECRETS.token);
    expect(w.calls.every((c) => c.env.CLOUDFLARE_API_TOKEN === SECRETS.token && c.env.CLOUDFLARE_ACCOUNT_ID === SECRETS.accountId)).toBe(true);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "the pipeline creates the two Pages projects if missing"
  it("does not create a project that already exists", async () => {
    const w = stubWrangler(["gtm-dashboard", "gtm-dashboard-staging"]);
    const out = fakeOut({ appEnv: "production", siteOrigin: PROD_ORIGIN, googleOAuthClientId: PROD_CLIENT });
    const r = await deploy({ env: "production", outDir: out, secrets: SECRETS, git: MAIN, run: w.run });
    expect(r.ok).toBe(true);
    const lines = w.calls.map((c) => c.args.join(" "));
    expect(lines.some((l) => (l.search(/^pages project create/) !== -1))).toBe(false);
    expect(lines.find((l) => (l.search(/^pages deploy /) !== -1))).toMatch(/--project-name[ =]gtm-dashboard(\s|$)/);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "Only CI deploys, only from protected `main`"
  it("refuses to deploy production from anything but a push to main", async () => {
    for (const git of [
      { ref: "refs/heads/bp-09b", event: "push", sha: "abc" },
      { ref: "refs/pull/40/merge", event: "pull_request", sha: "abc" },
      { ref: "refs/heads/main", event: "workflow_dispatch", sha: "abc" },
    ]) {
      const w = stubWrangler(["gtm-dashboard"]);
      const out = fakeOut({ appEnv: "production", siteOrigin: PROD_ORIGIN, googleOAuthClientId: PROD_CLIENT });
      const r = await deploy({ env: "production", outDir: out, secrets: SECRETS, git, run: w.run });
      expect(r.ok, JSON.stringify(git)).toBe(false);
      expect(w.calls.filter((c) => c.args[0] === "pages" && c.args[1] === "deploy")).toEqual([]);
    }
  });

  // @spec: prompts/BP-09b-static-site-ops.md "a deploy with a wrong OAuth client id"
  it("refuses a build whose identity does not match the target (wrong OAuth client or address)", async () => {
    const cases = [
      { env: "staging" as const, out: { appEnv: "staging" as const, siteOrigin: STAGING_ORIGIN, googleOAuthClientId: PROD_CLIENT } },
      { env: "staging" as const, out: { appEnv: "production" as const, siteOrigin: PROD_ORIGIN, googleOAuthClientId: PROD_CLIENT } },
      { env: "production" as const, out: { appEnv: "production" as const, siteOrigin: PROD_ORIGIN, googleOAuthClientId: STAGING_CLIENT } },
      { env: "production" as const, out: { appEnv: "staging" as const, siteOrigin: STAGING_ORIGIN, googleOAuthClientId: STAGING_CLIENT } },
    ];
    for (const c of cases) {
      const w = stubWrangler(["gtm-dashboard", "gtm-dashboard-staging"]);
      const r = await deploy({ env: c.env, outDir: fakeOut(c.out), secrets: SECRETS, git: MAIN, run: w.run });
      expect(r.ok, JSON.stringify(c)).toBe(false);
      expect(r.message).toMatch(/client|address|environment/i);
      expect(w.calls.filter((x) => x.args[1] === "deploy")).toEqual([]);
    }
  });

  // @spec: prompts/BP-09b-static-site-ops.md "a failed build mid-deploy"
  it("a failed upload reports failure, never success, and leaves the previous deployment serving", async () => {
    const w = stubWrangler(["gtm-dashboard-staging"], { failOn: /^pages deploy/ });
    const out = fakeOut({ appEnv: "staging", siteOrigin: STAGING_ORIGIN, googleOAuthClientId: STAGING_CLIENT });
    const r = await deploy({ env: "staging", outDir: out, secrets: SECRETS, git: MAIN, run: w.run });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/previous|still serving|nothing changed/i);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "the first production deploy and any deploy that changes `status.json` still print a plain deploy summary"
  it("prints a plain deploy summary for the first production deploy and for a status.json change", async () => {
    const w = stubWrangler([]);
    const out = fakeOut({ appEnv: "production", siteOrigin: PROD_ORIGIN, googleOAuthClientId: PROD_CLIENT });
    const first = await deploy({ env: "production", outDir: out, secrets: SECRETS, git: MAIN, run: w.run, statusChanged: false });
    expect(first.summary).toMatch(/first production deploy/i);
    expect(first.summary).toContain(MAIN.sha.slice(0, 7));
    const w2 = stubWrangler(["gtm-dashboard"]);
    const second = await deploy({ env: "production", outDir: out, secrets: SECRETS, git: MAIN, run: w2.run, statusChanged: true });
    expect(second.summary).toMatch(/status\.json/i);
    const w3 = stubWrangler(["gtm-dashboard"]);
    const quiet = await deploy({ env: "production", outDir: out, secrets: SECRETS, git: MAIN, run: w3.run, statusChanged: false });
    expect(quiet.summary ?? "").not.toMatch(/first production deploy/i);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "builds the static export per environment"
  it("each environment's build sets its own APP_ENV in deploy.yml; staging never builds with the production address", () => {
    const wf = stripComments(readWorkflow("deploy.yml"));
    expect(wf).toMatch(/NEXT_PUBLIC_APP_ENV:\s*staging/);
    expect(wf).toMatch(/NEXT_PUBLIC_APP_ENV:\s*production/);
    const all = [...jobs(wf).values()];
    const staging = all.find((j) => (j.search(/NEXT_PUBLIC_APP_ENV:\s*staging/) !== -1))!;
    expect(staging).not.toContain(PROD_ORIGIN + "\n");
    expect(staging).not.toMatch(/NEXT_PUBLIC_SITE_ORIGIN:\s*https:\/\/gtm-dashboard\.pages\.dev/);
  });
});

describe("BP-09b one-step rollback against a fake Pages API (SEC-51)", () => {
  const deps = [
    { id: "d3", created_on: "2026-12-09T10:00:00Z", environment: "production" as const, latest_stage: { name: "deploy", status: "success" as const }, is_current: true },
    { id: "d2", created_on: "2026-12-08T10:00:00Z", environment: "production" as const, latest_stage: { name: "deploy", status: "failure" as const } },
    { id: "p1", created_on: "2026-12-08T09:00:00Z", environment: "preview" as const, latest_stage: { name: "deploy", status: "success" as const } },
    { id: "d1", created_on: "2026-12-07T10:00:00Z", environment: "production" as const, latest_stage: { name: "deploy", status: "success" as const } },
  ];

  // @spec: prompts/BP-09b-static-site-ops.md "rollback restores the previous build"
  it("rolls back to the newest earlier successful production deployment", async () => {
    const api = fakePagesApi(deps);
    const r = await rollback({ project: "gtm-dashboard", api });
    expect(r.rolledBackTo).toBe("d1");
    expect(api.current).toBe("d1");
    expect(api.calls).toEqual(["list gtm-dashboard", "rollback gtm-dashboard d1"]);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "a bad deploy can be rolled back in one step"
  it("refuses with a plain message when there is no earlier good build", async () => {
    const api = fakePagesApi([deps[0]]);
    await expect(rollback({ project: "gtm-dashboard", api })).rejects.toThrow(/no earlier|nothing to roll back/i);
    expect(api.calls.filter((c) => c.startsWith("rollback"))).toEqual([]);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "one-click rollback documented"
  it("the rollback workflow, if any, only rolls back: it never builds or uploads", () => {
    let wf: string | null = null;
    try {
      wf = readWorkflow("rollback.yml");
    } catch {
      wf = null;
    }
    if (wf === null) return; // documented dashboard rollback only (RUNBOOK); nothing to check
    const t = stripComments(wf);
    expect(t).not.toMatch(/pages deploy|pnpm build|next build/);
    expect(t).toMatch(/tooling\/ops\/rollback\.mjs/);
    expect(lintWorkflow(wf, "rollback.yml").ok).toBe(true);
  });
});

describe("BP-09b per-environment headers stay out of the committed file (D420)", () => {
  // @spec: prompts/BP-09b-static-site-ops.md "`public/_headers` stays committed and equal to `headersFile()`'s default output"
  it("public/_headers equals headersFile()'s default output", () => {
    expect(readFileSync(path.join(ROOT, "public", "_headers"), "utf8")).toBe(headersFile());
  });
});
