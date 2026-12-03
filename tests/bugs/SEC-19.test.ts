// SEC-19: a Google token is never accepted without checking (a) each needed scope was
// granted and (b) it belongs to the workspace's connected account. The token lives only in
// memory — never persisted or logged (re-tested by GC-G4 elsewhere).
import { describe, it, expect } from "vitest";
import { interpretTokenResponse } from "../../src/lib/auth/signin";
import { SIGNIN_SCOPES } from "../../src/lib/auth/scopes";
import { handle as fakeSignin } from "../../src/fakes/signin";

const NOW = 1_700_000_000_000;

describe("SEC-19 scopes and account are verified before a token is used", () => {
  it("refuses a token missing the drive.appdata scope and names the missing scope", () => {
    const resp = fakeSignin({ op: "requestAccessToken", scenario: "partial_scopes" });
    const r = interpretTokenResponse(resp, { nowMs: NOW, neededScopes: SIGNIN_SCOPES });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("scopes_missing");
      expect(r.missingScopes).toContain("https://www.googleapis.com/auth/drive.appdata");
    }
  });

  it("accepts a token when every needed scope is granted", () => {
    const resp = fakeSignin({ op: "requestAccessToken" });
    const r = interpretTokenResponse(resp, {
      nowMs: NOW,
      neededScopes: SIGNIN_SCOPES,
      accountEmail: "founder@example.com",
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.token.email).toBe("founder@example.com");
      expect(r.token.expiresAtMs).toBe(NOW + 3599 * 1000);
    }
  });

  it("refuses a token for a different account than the one connected to the workspace", () => {
    const resp = fakeSignin({ op: "requestAccessToken" });
    const r = interpretTokenResponse(resp, {
      nowMs: NOW,
      neededScopes: SIGNIN_SCOPES,
      expectedEmail: "founder@example.com",
      accountEmail: "stranger@example.com",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe("wrong_account");
  });
});
