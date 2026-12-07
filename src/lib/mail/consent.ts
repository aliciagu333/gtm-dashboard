/**
 * "Connect Gmail" consent (BP-03e, ARCHITECTURE_V2_INTEGRITY §5). Gmail scopes are asked later
 * than sign-in, from the founder's own click, with a plain reason (incremental consent). The
 * returned token is judged by the same interpreter as sign-in, with the Gmail scopes required:
 * a token missing gmail.send or gmail.readonly is refused (EM-26), a Workspace admin block shows
 * the trust guide (EM-23), and the mailbox must be the signed-in founder's own Gmail (GC-A7).
 */
import { GMAIL_SCOPES, SIGNIN_REQUEST_SCOPES } from "@/lib/auth/scopes";
import { interpretTokenResponse, type SignInResult } from "@/lib/auth/signin";

/** Request sign-in's scopes again plus Gmail, so the new token covers backup and mail. */
export function gmailConnectScopes(): string[] {
  return [...new Set([...SIGNIN_REQUEST_SCOPES, ...GMAIL_SCOPES])];
}

export const GMAIL_CONNECT_MESSAGES = {
  why: "We ask for two things: to send the emails you approve, and to read replies so we stop the moment someone answers. We never read the rest of your inbox into the app.",
  scopes_missing: "We need send and read to stop on replies. Tick both boxes when Google asks.",
  admin_blocked:
    "Your Google Workspace admin hasn't trusted this app for Gmail yet. Here's a 2-minute guide to trust this app in your Google Admin.",
  wrong_account: "That's a different Google account. Connect the Gmail you signed in with: {email}.",
} as const;

export interface GmailConsentOpts {
  nowMs: number;
  accountEmail: string | null;
  expectedEmail?: string | null;
}

export function interpretGmailConsent(resp: unknown, opts: GmailConsentOpts): SignInResult {
  const r = (resp ?? {}) as Record<string, unknown>;
  // Some admin blocks arrive as the bare error code.
  if (r.error === "admin_policy_enforced") {
    return { ok: false, code: "admin_blocked", message: GMAIL_CONNECT_MESSAGES.admin_blocked };
  }
  const out = interpretTokenResponse(resp, {
    nowMs: opts.nowMs,
    neededScopes: [...GMAIL_SCOPES],
    accountEmail: opts.accountEmail,
    expectedEmail: opts.expectedEmail ?? null,
  });
  if (out.ok) return out;
  if (out.code === "scopes_missing") return { ...out, message: GMAIL_CONNECT_MESSAGES.scopes_missing };
  if (out.code === "admin_blocked") return { ...out, message: GMAIL_CONNECT_MESSAGES.admin_blocked };
  if (out.code === "wrong_account") {
    return { ...out, message: GMAIL_CONNECT_MESSAGES.wrong_account.replace("{email}", opts.expectedEmail ?? "") };
  }
  return out;
}
