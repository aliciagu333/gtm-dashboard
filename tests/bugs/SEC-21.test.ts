// SEC-21: a NEXT_PUBLIC_ variable named like a secret would be inlined into the browser bundle.
import { describe, it, expect } from "vitest";
import { scanPublicEnvNames } from "../../tooling/checks/secret-scan.mjs";

describe("SEC-21 no secret-named public env vars", () => {
  it("rejects NEXT_PUBLIC_*KEY/SECRET/TOKEN and allows the public OAuth client id", () => {
    expect(scanPublicEnvNames(["NEXT_PUBLIC_ANTHROPIC_KEY"]).ok).toBe(false);
    expect(scanPublicEnvNames(["NEXT_PUBLIC_SERVICE_SECRET"]).ok).toBe(false);
    expect(scanPublicEnvNames(["NEXT_PUBLIC_GOOGLE_OAUTH_CLIENT_ID"]).ok).toBe(true);
    expect(scanPublicEnvNames(["NEXT_PUBLIC_APP_VERSION"]).ok).toBe(true);
  });
});
