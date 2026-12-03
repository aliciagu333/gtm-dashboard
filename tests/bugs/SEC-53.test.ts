// SEC-53: a Google Workspace admin blocks the unreviewed app. The app detects the
// admin-policy error and routes to the 2-minute "trust this app" guide; the manual
// (copy-and-send) path is never removed.
import { describe, it, expect } from "vitest";
import { interpretTokenResponse } from "../../src/lib/auth/signin";
import { SIGNIN_SCOPES } from "../../src/lib/auth/scopes";
import { handle as fakeSignin } from "../../src/fakes/signin";

describe("SEC-53 Workspace admin block shows the trust guide", () => {
  it("maps the admin_policy error to admin_blocked with a guide message", () => {
    const resp = fakeSignin({ op: "requestAccessToken", scenario: "admin_block" });
    const r = interpretTokenResponse(resp, { nowMs: 1_700_000_000_000, neededScopes: SIGNIN_SCOPES });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("admin_blocked");
      expect(r.message.toLowerCase()).toContain("admin");
    }
  });
});
