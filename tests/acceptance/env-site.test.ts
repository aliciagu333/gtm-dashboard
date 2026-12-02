import { readFileSync, mkdtempSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertEnvConsistency, EnvMismatchError, PRODUCTION_IDENTITY } from "@/lib/env";
import { assertAllowedRecipient, RecipientNotAllowedError } from "@/lib/send-guard";
import { scanServerCode, scanHosts, scanBuiltSite } from "../../tooling/checks/site.mjs";
import { fixture } from "../support/helpers";

describe("BR-6 environment isolation + D118 static-site checks", () => {
  // @spec: prompts/BP-00a-build-rails.md "Given a staging build using the production Google OAuth client id, or a staging send to an address not in the test-recipient list"
  it("refuses a staging build with the production OAuth id, and a staging send to a non-test recipient", () => {
    try {
      assertEnvConsistency({ appEnv: "staging", siteOrigin: "https://staging.example.com", googleOAuthClientId: PRODUCTION_IDENTITY.googleOAuthClientId });
      throw new Error("expected throw");
    } catch (e) {
      expect(e).toBeInstanceOf(EnvMismatchError);
      expect((e as EnvMismatchError).field).toBe("googleOAuthClientId");
    }
    expect(() => assertAllowedRecipient({ appEnv: "staging", to: "prospect@realcompany.example", allowlist: ["aliciagu333@gmail.com"] })).toThrow(RecipientNotAllowedError);
  });

  // @spec: prompts/BP-00a-build-rails.md "Given a planted server route, a fetch to an unlisted host, or an `sk-ant-` string in the built site"
  it("fails a server route, a fetch to an unlisted host, and an sk-ant string in the built site", () => {
    expect(scanServerCode([fixture("server-route", "route.ts"), fixture("use-server.ts")]).ok).toBe(false);
    expect(scanHosts([fixture("unlisted-host.ts")]).ok).toBe(false);

    const dir = mkdtempSync(path.join(tmpdir(), "gtm-site-"));
    try {
      mkdirSync(path.join(dir, "_next"), { recursive: true });
      const key = ["sk", "ant", "api03", "Q".repeat(40)].join("-");
      writeFileSync(path.join(dir, "_next", "app.js"), `const k="${key}"`);
      expect(scanBuiltSite(dir).ok).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
