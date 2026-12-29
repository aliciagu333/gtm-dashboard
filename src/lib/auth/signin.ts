/**
 * Interpret a Google Identity Services token response (ARCHITECTURE_V2_INTEGRITY §5).
 * Pure and dependency-injected: the caller passes the raw response (from GIS or the fake),
 * the needed scopes, the clock, and the workspace's connected account. Every expected
 * failure is RETURNED as {ok:false, code, message} — never thrown (UI-13) — so the UI can
 * show a specific plain-language message. Scopes and the account are verified before any
 * token is accepted (SEC-19); a single-use nonce guards replay/CSRF (DB-84).
 */
import type { GoogleToken } from "./token";
import { missingScopes, toScopeList } from "./scopes";

export type SignInCode =
  | "popup_blocked"
  | "popup_closed"
  | "scopes_missing"
  | "admin_blocked"
  | "not_test_user"
  | "wrong_account"
  | "state_mismatch"
  | "token_error";

export interface SignInSuccess {
  ok: true;
  token: GoogleToken;
}
export interface SignInFailure {
  ok: false;
  code: SignInCode;
  message: string;
  missingScopes?: string[];
}
export type SignInResult = SignInSuccess | SignInFailure;

export const MESSAGES: Record<SignInCode, string> = {
  popup_blocked: "Your browser blocked the Google sign-in pop-up. Allow pop-ups for this site, then try again.",
  popup_closed:
    "The Google window closed before you finished. Try again. If Google says the app isn't verified, press Advanced, then continue. If it says access is blocked, your account needs adding as a test user.",
  scopes_missing: "We need Drive access to keep your work safe. Allow it to continue, or try with sample data.",
  admin_blocked: "Your Google Workspace admin hasn't trusted this app yet. Here's a 2-minute guide to allow it.",
  not_test_user:
    "This app is still in Google's test phase, which allows up to 100 test users added by hand. Ask whoever runs this copy of the app to add your Google account, then try again.",
  wrong_account: "That's a different Google account than the one connected to this workspace. Sign in with {email}.",
  state_mismatch: "Sign-in couldn't be verified. Please start again.",
  token_error: "Google sign-in didn't complete. Please try again.",
};

/** Google's own short code, so a screenshot says what refused (D279). Nothing else is echoed. */
function refused(code: unknown): SignInFailure {
  const said = typeof code === "string" && /^[a-z_]{1,60}$/.test(code) ? ` (Google said: ${code})` : "";
  return { ok: false, code: "token_error", message: MESSAGES.token_error + said };
}

export interface InterpretOpts {
  nowMs: number;
  neededScopes: string[];
  /** The workspace's connected account, if one is already set. */
  expectedEmail?: string | null;
  /** The account email resolved for this response (from the id token / profile). */
  accountEmail?: string | null;
  /** A single-use nonce we sent with the request (DB-84); omit when not used. */
  sentState?: string;
  /** States already consumed, to reject a replay (DB-84). */
  seenStates?: Set<string>;
}

function fail(code: SignInCode, extra?: Partial<SignInFailure>): SignInFailure {
  return { ok: false, code, message: MESSAGES[code], ...extra };
}

export function interpretTokenResponse(resp: unknown, opts: InterpretOpts): SignInResult {
  const r = (resp ?? {}) as Record<string, unknown>;

  // A blocked pop-up (GIS surfaces this instead of a token).
  if (r.type === "popup_failed_to_open") return fail("popup_blocked");
  if (r.type === "popup_closed") return fail("popup_closed");
  if (r.type === "script_failed") return fail("token_error", { message: "Google sign-in couldn't load. Check your connection, then try again." });

  // An error response: a Workspace admin block, or anything else.
  if (r.error) {
    const desc = String(r.error_description ?? r.error ?? "");
    if (r.error === "access_denied" && /admin|policy/i.test(desc)) return fail("admin_blocked");
    // Unverified app in Google's testing phase: only the hand-edited test-user list may sign in (D642).
    if (r.error === "access_denied" && /being tested|testers?\b|test users?/i.test(desc)) return fail("not_test_user");
    return refused(r.error);
  }

  // Single-use nonce (DB-84): reject a mismatched or replayed state before using the token.
  if (opts.sentState !== undefined) {
    const got = r.state as string | undefined;
    if (got !== opts.sentState || (opts.seenStates?.has(got ?? "") ?? false)) {
      return fail("state_mismatch");
    }
  }

  if (!r.access_token) return refused(r.type);

  // Every needed scope must have been granted (granular consent — SEC-19).
  const missing = missingScopes((r.scope as string) ?? "", opts.neededScopes);
  if (missing.length) return fail("scopes_missing", { missingScopes: missing });

  // The token's account must match the workspace's connected account (SEC-19 / DB-84).
  const email = (opts.accountEmail ?? (r.email as string) ?? "") as string;
  if (opts.expectedEmail && email && email !== opts.expectedEmail) {
    return { ok: false, code: "wrong_account", message: MESSAGES.wrong_account.replace("{email}", opts.expectedEmail) };
  }

  if (opts.sentState !== undefined && opts.seenStates) opts.seenStates.add(opts.sentState);

  const token: GoogleToken = {
    accessToken: r.access_token as string,
    scopes: toScopeList((r.scope as string) ?? ""),
    email,
    expiresAtMs: opts.nowMs + Number(r.expires_in ?? 0) * 1000,
  };
  return { ok: true, token };
}

/** A fresh single-use nonce for a sign-in request (DB-84). */
export function createSignInState(): string {
  const a = new Uint8Array(16);
  (globalThis.crypto ?? (crypto as Crypto)).getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, "0")).join("");
}
