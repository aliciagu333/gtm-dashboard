/**
 * Fake Google Identity Services token flow (browser, no refresh tokens — D122).
 * Reproduces tests/contracts/recorded/signin.json (CC-36).
 */
export interface FakeRequest {
  op?: string;
  scenario?: string;
  [k: string]: unknown;
}

const FULL_SCOPE =
  "https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/drive.appdata";

export function handle(request: FakeRequest): unknown {
  if (request.op === "useAccessToken") {
    if (request.scenario === "expired") {
      return { error: { code: 401, message: "Invalid Credentials", status: "UNAUTHENTICATED" } };
    }
    return { ok: true };
  }
  // requestAccessToken
  switch (request.scenario) {
    case "partial_scopes":
      return {
        access_token: "ya29.FAKE2",
        token_type: "Bearer",
        expires_in: 3599,
        scope: "https://www.googleapis.com/auth/gmail.readonly",
      };
    case "popup_blocked":
      return { type: "popup_failed_to_open", message: "Popup window failed to open." };
    case "admin_block":
      return { error: "access_denied", error_description: "Administrator policy blocks this app." };
    default:
      return { access_token: "ya29.FAKE", token_type: "Bearer", expires_in: 3599, scope: FULL_SCOPE };
  }
}
