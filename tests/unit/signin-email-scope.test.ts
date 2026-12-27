// D270 (Tier 1, sign-in): Google's userinfo gives an email address only when the email scope was
// granted. Without it the app had no founder address: "Connect Gmail" refused every account.
import { describe, it, expect, vi, afterEach } from "vitest";
import { requestGoogleToken } from "@/lib/auth/gis";
import { SCOPE, SIGNIN_REQUEST_SCOPES } from "@/lib/auth/scopes";
import { gmailConnectScopes } from "@/lib/mail/consent";

/** Stands in for Google: userinfo answers with only what the granted scopes allow. */
function fakeGoogle() {
  let granted: string[] = [];
  vi.stubGlobal("window", {
    google: {
      accounts: {
        oauth2: {
          initTokenClient: (c: { scope: string; callback: (r: unknown) => void }) => ({
            requestAccessToken: () => {
              granted = c.scope.split(" ");
              c.callback({ access_token: "ya29.fake", expires_in: 3599, scope: c.scope });
            },
          }),
        },
      },
    },
  });
  vi.stubGlobal("fetch", async () => ({
    ok: true,
    json: async () => ({
      name: "Lane Founder",
      ...(granted.includes(SCOPE.email) ? { email: "founder@gmail.com", email_verified: true } : {}),
    }),
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe("Google sign-in gets the founder's address (D270)", () => {
  it.each([
    ["sign-in", SIGNIN_REQUEST_SCOPES],
    ["Connect Gmail", gmailConnectScopes()],
  ])("%s asks for the email scope and reads the address back", async (_name, scopes) => {
    fakeGoogle();
    const r = await requestGoogleToken("1-a.apps.googleusercontent.com", [...scopes]);
    expect(r.accountEmail).toBe("founder@gmail.com");
  });
});
