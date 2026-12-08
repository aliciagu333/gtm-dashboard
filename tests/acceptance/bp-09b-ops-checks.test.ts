// BP-09b acceptance: per-environment headers, the deployed-headers check, the Google limits
// check typed into status.json (D420: nothing counts founders, D118), and the post-deploy smoke.
import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { headersFile, CONNECT_SRC } from "@/lib/app/security-headers";
import { parseOperatorStatus } from "@/lib/ops/operator-status";
import { writeEnvHeaders } from "../../tooling/headers-env.mjs";
import { checkDeployedHeaders, checkHeadersFile } from "../../tooling/ops/check-headers.mjs";
import { googleStatusCheck } from "../../tooling/ops/google-status.mjs";
import { smokeCheck } from "../../tooling/ops/smoke.mjs";

function parseHeadersFile(text: string): Record<string, string> {
  const h: Record<string, string> = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^\s+([A-Za-z-]+):\s*(.*)$/);
    if (m) h[m[1].toLowerCase()] = m[2];
  }
  return h;
}

function tempOut(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "gtm-hdr-"));
  writeFileSync(path.join(dir, "_headers"), headersFile());
  return dir;
}

describe("BP-09b headers per environment (SEC-50, SEC-29, D420)", () => {
  // @spec: prompts/BP-09b-static-site-ops.md "on staging and previews also `X-Robots-Tag: noindex`"
  it("staging and preview builds add X-Robots-Tag: noindex; production does not; the CSP stays", () => {
    for (const appEnv of ["staging", "preview"] as const) {
      const out = tempOut();
      writeEnvHeaders({ outDir: out, appEnv });
      const text = readFileSync(path.join(out, "_headers"), "utf8");
      expect(text).toMatch(/X-Robots-Tag:\s*noindex/i);
      expect(text).toMatch(/Content-Security-Policy:/);
    }
    const out = tempOut();
    writeEnvHeaders({ outDir: out, appEnv: "production" });
    const prod = readFileSync(path.join(out, "_headers"), "utf8");
    expect(prod).not.toMatch(/X-Robots-Tag/i);
    expect(prod).toBe(headersFile());
  });

  // @spec: prompts/BP-09b-static-site-ops.md "the per-environment variants are written only to `out/_headers` at build"
  it("the committed public/_headers is never the per-environment variant", () => {
    expect(readFileSync(path.join(ROOT, "public", "_headers"), "utf8")).not.toMatch(/X-Robots-Tag/i);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "Given each deployed site Then the response headers include the CSP allowlist, Trusted Types, HSTS, nosniff, Referrer-Policy and Permissions-Policy"
  it("the deployed-headers check passes the real headers and names each missing one", () => {
    const good = parseHeadersFile(headersFile());
    expect(checkDeployedHeaders(good, { env: "production" }).ok).toBe(true);
    for (const missing of ["content-security-policy", "strict-transport-security", "x-content-type-options", "referrer-policy", "permissions-policy"]) {
      const h = { ...good };
      delete h[missing];
      const r = checkDeployedHeaders(h, { env: "production" });
      expect(r.ok, missing).toBe(false);
      expect(r.violations.join("\n").toLowerCase()).toContain(missing);
    }
    const noTT = { ...good, "content-security-policy": good["content-security-policy"].replace(/;\s*require-trusted-types-for 'script'/, "") };
    expect(checkDeployedHeaders(noTT, { env: "production" }).ok).toBe(false);
    // Staging must also carry noindex.
    expect(checkDeployedHeaders(good, { env: "staging" }).ok).toBe(false);
    expect(checkDeployedHeaders({ ...good, "x-robots-tag": "noindex" }, { env: "staging" }).ok).toBe(true);
  });

  // SEC-51 also: a build that calls an unknown host fails before upload.
  // @spec: docs/spec/BUG_PREVENTION.md "CSP connect-src allowlist blocks unknown hosts"
  it("the headers-file check fails a connect-src with any host beyond the allowlist", () => {
    expect(checkHeadersFile(headersFile()).ok).toBe(true);
    const evil = headersFile().replace("https://dns.google", "https://dns.google https://collector.example.net");
    const r = checkHeadersFile(evil);
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toContain("collector.example.net");
    expect(CONNECT_SRC).not.toContain("https://collector.example.net");
  });
});

describe("BP-09b Google limits typed into status.json (EM-20, EM-24, D420)", () => {
  const base = { sending: "on", message: "", google_consent_status: "in_production", google_users: 12, google_verification: "unverified" };

  // @spec: prompts/BP-09b-static-site-ops.md "Given `status.json` with `google_users` 90 or more and `google_verification` not `verified` Then the production deploy check warns with a plain message and the deploy summary shows \"N of 100 founders\""
  it("warns at 90 or more unverified founders, with 'N of 100 founders' in the line", () => {
    const r = googleStatusCheck({ ...base, google_users: 90 });
    expect(r.level).toBe("warn");
    expect(r.line).toMatch(/90 of 100 founders/);
    expect(googleStatusCheck({ ...base, google_users: 89 }).level).toBe("ok");
    expect(googleStatusCheck({ ...base, google_users: 89 }).line).toMatch(/89 of 100 founders/);
    expect(googleStatusCheck({ ...base, google_users: 140, google_verification: "verified" }).level).toBe("ok");
  });

  // @spec: prompts/BP-09b-static-site-ops.md "Given `google_consent_status` not `in_production` Then the production deploy check fails"
  it("fails when the consent screen is not 'In production', in plain words", () => {
    for (const s of ["testing", "", undefined]) {
      const r = googleStatusCheck({ ...base, google_consent_status: s });
      expect(r.level, String(s)).toBe("fail");
      expect(r.line).toMatch(/In production/);
      expect(r.line).toMatch(/7 days/);
    }
  });

  // @spec: prompts/BP-09b-static-site-ops.md "Given the production consent screen Then its status is \"In production\", so founders' sign-ins don't expire after 7 days"
  it("the committed status.json is valid, sending on, and records the consent screen as in_production", () => {
    const raw = JSON.parse(readFileSync(path.join(ROOT, "public", "status.json"), "utf8"));
    const s = parseOperatorStatus(raw);
    expect(s).not.toBeNull();
    expect(s!.sending).toBe("on");
    expect(raw.google_consent_status).toBe("in_production");
    expect(googleStatusCheck(raw).level).not.toBe("fail");
  });
});

describe("BP-09b post-deploy smoke (JOB-43 re-test)", () => {
  function fakeFetch(routes: Record<string, { status: number; body?: string; headers?: Record<string, string> }>) {
    return async (url: string) => {
      const p = new URL(url).pathname;
      const r = routes[p] ?? { status: 404 };
      return new Response(r.body ?? "", { status: r.status, headers: r.headers ?? {} });
    };
  }
  const goodHeaders = parseHeadersFile(headersFile());

  // @spec: prompts/BP-09b-static-site-ops.md "CI checks the deployed headers"
  it("passes when the page, status.json and headers are served", async () => {
    const r = await smokeCheck({
      siteUrl: "https://gtm-dashboard-df4.pages.dev",
      env: "production",
      fetch: fakeFetch({
        "/": { status: 200, body: "<!doctype html>", headers: goodHeaders },
        "/status.json": { status: 200, body: JSON.stringify({ sending: "on", message: "" }), headers: goodHeaders },
      }),
    });
    expect(r.ok).toBe(true);
  });

  // @spec: prompts/BP-09b-static-site-ops.md "CI checks the deployed headers"
  it("the short and the full commit sha are the same build, and another build still fails (D429)", async () => {
    const sha = "0a5c4ac799ebe4adf879fa62fc13f06f3b7a2075";
    const stagingHeaders = { ...goodHeaders, "x-robots-tag": "noindex" };
    const routes = (version: string) => ({
      "/": { status: 200, body: "<!doctype html>", headers: stagingHeaders },
      "/status.json": { status: 200, body: JSON.stringify({ sending: "on", message: "" }), headers: stagingHeaders },
      "/build-info.json": { status: 200, body: JSON.stringify({ version }), headers: stagingHeaders },
    });
    const site = { siteUrl: "https://gtm-dashboard-staging.pages.dev", env: "staging" as const };
    for (const expectVersion of [sha, sha.slice(0, 7)]) {
      const r = await smokeCheck({ ...site, fetch: fakeFetch(routes(sha)), expectVersion });
      expect({ expectVersion, ok: r.ok, line: r.line }).toEqual({ expectVersion, ok: true, line: r.line });
    }
    const older = await smokeCheck({ ...site, fetch: fakeFetch(routes("1111111222222233333334444444555555566666")), expectVersion: sha });
    expect(older.ok).toBe(false);
    expect(older.line).toMatch(/not the new/);
    // An empty or too-short recorded version is a prefix of every sha: it must never pass (D194).
    for (const served of ["", "0", "0a5c4a", "dev"]) {
      const r = await smokeCheck({ ...site, fetch: fakeFetch(routes(served)), expectVersion: sha });
      expect({ served, ok: r.ok }).toEqual({ served, ok: false });
    }
  });

  // @spec: prompts/BP-09b-static-site-ops.md "CI checks the deployed headers"
  it("fails with a plain line when status.json is missing or the headers are gone", async () => {
    const noStatus = await smokeCheck({
      siteUrl: "https://gtm-dashboard-df4.pages.dev",
      env: "production",
      fetch: fakeFetch({ "/": { status: 200, body: "<!doctype html>", headers: goodHeaders } }),
    });
    expect(noStatus.ok).toBe(false);
    expect(noStatus.line).toMatch(/status\.json/);
    const noHeaders = await smokeCheck({
      siteUrl: "https://gtm-dashboard-df4.pages.dev",
      env: "production",
      fetch: fakeFetch({ "/": { status: 200, body: "x" }, "/status.json": { status: 200, body: "{\"sending\":\"on\",\"message\":\"\"}" } }),
    });
    expect(noHeaders.ok).toBe(false);
  });
});
