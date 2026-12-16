/**
 * In-browser fake of the MSAL.js popup client for e2e (BP-26), the same behaviour as
 * tests/support/fake-outlook.ts's fakeMsal. Loaded with import() only when Playwright set
 * window.__GTM_E2E__ outside a production build; nothing here reaches Microsoft. It grants exactly
 * the requested scopes plus the sign-in basics MSAL adds, or fails the way Microsoft does when a
 * tenant needs admin approval, blocks the app, or the popup is blocked.
 */
import type { MsalAuthResult, MsalClient } from "@/lib/auth/microsoft";

export type FakeMsalMode = "ok" | "consent_required" | "admin_approval" | "popup_blocked" | "cancelled";

/** A recognisable test-only token (never a real credential). */
export const FAKE_OUTLOOK_TOKEN = "e2e-outlook-TESTONLY";

class FakeMsalError extends Error {
  constructor(
    readonly errorCode: string,
    readonly errorMessage: string,
    readonly subError = "",
  ) {
    super(`${errorCode}: ${errorMessage}`);
  }
}

export function fakeMsalClient(o: { mode?: FakeMsalMode; address: string; nowMs: () => number }): MsalClient {
  const mode = o.mode ?? "ok";
  const answer = async (req: { scopes: string[] }): Promise<MsalAuthResult> => {
    switch (mode) {
      case "consent_required":
        throw new FakeMsalError("invalid_grant", "AADSTS65001: The user or administrator has not consented to use the application.", "consent_required");
      case "admin_approval":
        throw new FakeMsalError("access_denied", "AADSTS90094: The grant requires admin permission.");
      case "popup_blocked":
        throw new FakeMsalError("popup_window_error", "Error opening popup window.");
      case "cancelled":
        throw new FakeMsalError("user_cancelled", "User cancelled the flow.");
      default: {
        const exp = o.nowMs() + 3_600_000;
        return { accessToken: FAKE_OUTLOOK_TOKEN, expiresOn: { getTime: () => exp }, scopes: [...req.scopes, "openid", "profile", "offline_access"], account: { username: o.address } };
      }
    }
  };
  return { loginPopup: answer, acquireTokenSilent: answer };
}
