// SEC-27 (BP-09b): a staging or preview build never acts as production. Each build checks its
// APP_ENV, address and OAuth client at boot (BR-6, BP-00a) and the deploy script re-checks the
// built identity before upload; outside production mail goes only to the test-recipient list.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { assertEnvConsistency, PRODUCTION_IDENTITY } from "@/lib/env";
import { assertAllowedRecipient } from "@/lib/send-guard";
import { deploy } from "../../tooling/ops/deploy.mjs";
import { stubWrangler, fakeOut, STAGING_ORIGIN, STAGING_CLIENT } from "../support/ops";
import { ROOT } from "../support/helpers";

describe("SEC-27 staging and previews never carry production settings", () => {
  // @spec: prompts/BP-09b-static-site-ops.md "Given a staging or preview build Then it uses the staging OAuth client and can send only to the test-recipient list"
  it("a staging build with the production client id refuses to boot", () => {
    expect(() =>
      assertEnvConsistency({ appEnv: "staging", siteOrigin: STAGING_ORIGIN, googleOAuthClientId: PRODUCTION_IDENTITY.googleOAuthClientId }),
    ).toThrow(/production Google OAuth client/);
  });

  it("the deploy script refuses to upload a staging build that carries the production client", async () => {
    const w = stubWrangler(["gtm-dashboard-staging"]);
    const r = await deploy({
      env: "staging",
      outDir: fakeOut({ appEnv: "staging", siteOrigin: STAGING_ORIGIN, googleOAuthClientId: PRODUCTION_IDENTITY.googleOAuthClientId }),
      secrets: { token: "t", accountId: "a" },
      git: { ref: "refs/heads/main", event: "push", sha: "abc1234" },
      run: w.run,
    });
    expect(r.ok).toBe(false);
    expect(w.calls.some((c) => c.args[1] === "deploy")).toBe(false);
  });

  it("staging sends reach only the test-recipient list", () => {
    const allowlist: string[] = JSON.parse(readFileSync(path.join(ROOT, "tooling", "test-recipients.json"), "utf8")).recipients;
    expect(allowlist.length).toBeGreaterThan(0);
    expect(() => assertAllowedRecipient({ appEnv: "staging", to: "cto@prospect-co.io", allowlist })).toThrow();
    expect(() => assertAllowedRecipient({ appEnv: "staging", to: allowlist[0], allowlist })).not.toThrow();
  });

  it("the staging and production builds use different OAuth clients", () => {
    expect(STAGING_CLIENT).not.toBe(PRODUCTION_IDENTITY.googleOAuthClientId);
  });
});
