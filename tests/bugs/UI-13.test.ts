// UI-13: expected errors are RETURNED as {ok:false, code, message}, not thrown. Production
// never strips a known code into a generic "something went wrong". Only a real bug throws.
// (Home test at BP-01b against the sign-in result type; the full screen proof re-runs at BP-09.)
import { describe, it, expect } from "vitest";
import { interpretTokenResponse, MESSAGES } from "../../src/lib/auth/signin";
import { SIGNIN_SCOPES } from "../../src/lib/auth/scopes";
import { GENERIC_ERROR_MESSAGE } from "../../src/lib/errors";
import { handle as fakeSignin } from "../../src/fakes/signin";

describe("UI-13 expected errors are returned with a specific plain-language message", () => {
  it("returns (does not throw) a typed result for every expected sign-in failure", () => {
    for (const scenario of ["popup_blocked", "admin_block", "partial_scopes"]) {
      const resp = fakeSignin({ op: "requestAccessToken", scenario });
      let r: ReturnType<typeof interpretTokenResponse>;
      expect(() => {
        r = interpretTokenResponse(resp, { nowMs: 1, neededScopes: SIGNIN_SCOPES });
      }).not.toThrow();
      r = interpretTokenResponse(resp, { nowMs: 1, neededScopes: SIGNIN_SCOPES });
      expect(r.ok).toBe(false);
      if (!r.ok) {
        // A known code maps to its own plain-language message, never the generic fallback.
        expect(r.message).toBe(MESSAGES[r.code]);
        expect(r.message).not.toBe(GENERIC_ERROR_MESSAGE);
      }
    }
  });
});
