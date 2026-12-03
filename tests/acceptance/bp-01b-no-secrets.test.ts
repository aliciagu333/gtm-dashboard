import { describe, it, expect } from "vitest";
import { redactSecrets } from "../../src/lib/diagnostics/redact";
import { interpretTokenResponse } from "../../src/lib/auth/signin";
import { SIGNIN_SCOPES } from "../../src/lib/auth/scopes";
import { handle as fakeSignin } from "../../src/fakes/signin";

describe("BP-01b no Google token or AI key in any backup, log or diagnostics record", () => {
  it("redacts a Google access token and an sk-ant- key from any record (contains no Google token)", () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "contains no Google token"
    const record = {
      accessToken: "ya29.aVeryRealLookingToken",
      note: "backup ok",
      nested: { apiKey: "sk-ant-api03-SECRET", other: 1 },
      raw: "token=ya29.leaked in a string",
    };
    const json = JSON.stringify(redactSecrets(record));
    expect(json).not.toContain("ya29.aVeryRealLookingToken");
    expect(json).not.toContain("sk-ant-api03-SECRET");
    expect(json).not.toContain("ya29.leaked");
  });

  it("a sign-in failure result carries no access token (contains no Google token)", () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "contains no Google token"
    const resp = fakeSignin({ op: "requestAccessToken", scenario: "partial_scopes" });
    const r = interpretTokenResponse(resp, { nowMs: 1, neededScopes: SIGNIN_SCOPES });
    expect(JSON.stringify(r)).not.toContain("ya29");
  });

  it("a diagnostics line built from a backup never serializes a token (contains no Google token)", () => {
    // @spec: prompts/BP-01b-google-signin-drive-backup.md "contains no Google token"
    const diag = redactSecrets({ code: "backup_failed", context: { drive: "quota_full", token: "ya29.should-not-be-here" } });
    expect(JSON.stringify(diag)).not.toContain("ya29.should-not-be-here");
  });
});
