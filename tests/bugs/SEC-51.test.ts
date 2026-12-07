// SEC-51 (BP-09b): a malicious or broken deploy. Only CI deploys from protected main; the CSP
// connect-src allowlist blocks unknown hosts and the deploy refuses a build whose headers add
// one; the running version is shown in the app (and in every problem report).
import { describe, expect, it } from "vitest";
import { headersFile } from "@/lib/app/security-headers";
import { checkHeadersFile } from "../../tooling/ops/check-headers.mjs";
import { deploy } from "../../tooling/ops/deploy.mjs";
import { stubWrangler, fakeOut, STAGING_ORIGIN, STAGING_CLIENT } from "../support/ops";
import { buildProblemReport } from "@/lib/ops/problem-report";

describe("SEC-51 a build that calls an unknown host never ships", () => {
  it("the headers check names an unknown connect-src host", () => {
    const bad = headersFile().replace("connect-src 'self'", "connect-src 'self' https://exfil.example.org");
    const r = checkHeadersFile(bad);
    expect(r.ok).toBe(false);
    expect(r.violations.join("\n")).toContain("exfil.example.org");
  });

  it("a wildcard or missing connect-src also fails", () => {
    expect(checkHeadersFile(headersFile().replace("connect-src 'self'", "connect-src *")).ok).toBe(false);
    expect(checkHeadersFile(headersFile().replace(/connect-src [^;]+;\s*/, "")).ok).toBe(false);
  });

  it("the deploy refuses such a build before any upload", async () => {
    const w = stubWrangler(["gtm-dashboard-staging"]);
    const r = await deploy({
      env: "staging",
      outDir: fakeOut({
        appEnv: "staging",
        siteOrigin: STAGING_ORIGIN,
        googleOAuthClientId: STAGING_CLIENT,
        headers: headersFile().replace("https://dns.google", "https://dns.google https://exfil.example.org"),
      }),
      secrets: { token: "t", accountId: "a" },
      git: { ref: "refs/heads/main", event: "push", sha: "abc1234" },
      run: w.run,
    });
    expect(r.ok).toBe(false);
    expect(r.message).toMatch(/exfil\.example\.org/);
    expect(w.calls.some((c) => c.args[1] === "deploy")).toBe(false);
  });

  it("the version travels with every problem report", () => {
    const r = buildProblemReport({ version: "2026.12.10-3", userAgent: "UA", diagnostics: [], description: "x", redactNames: [] });
    expect(r.ok && r.report.text).toContain("2026.12.10-3");
  });
});
