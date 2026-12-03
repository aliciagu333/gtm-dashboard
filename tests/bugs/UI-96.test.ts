// UI-96: the Google sign-in popup is blocked. The app detects the blocked popup and shows a
// visible, actionable message (never a dead button, never a silent failure).
import { describe, it, expect } from "vitest";
import { interpretTokenResponse } from "../../src/lib/auth/signin";
import { SIGNIN_SCOPES } from "../../src/lib/auth/scopes";
import { handle as fakeSignin } from "../../src/fakes/signin";

describe("UI-96 blocked popup is detected and explained", () => {
  it("maps a popup_failed_to_open response to a popup_blocked result with a how-to message", () => {
    const resp = fakeSignin({ op: "requestAccessToken", scenario: "popup_blocked" });
    const r = interpretTokenResponse(resp, { nowMs: 1_700_000_000_000, neededScopes: SIGNIN_SCOPES });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.code).toBe("popup_blocked");
      expect(r.message.toLowerCase()).toContain("pop-up");
    }
  });
});
