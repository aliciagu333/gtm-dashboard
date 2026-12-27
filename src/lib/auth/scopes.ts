/**
 * Google OAuth scopes (ARCHITECTURE_V2_INTEGRITY §5). BP-01b asks for basic profile and
 * the non-sensitive `drive.appdata` scope so backups can go to the founder's own Drive;
 * the Gmail scopes are added in BP-03e. Scopes are asked step by step (incremental consent).
 *
 * The ENFORCED scope at sign-in is `drive.appdata`: it is the declinable scope that backups
 * depend on (granular consent lets a founder untick it). `profile` is always granted with
 * sign-in and is requested, not gated.
 */
export const SCOPE = {
  profile: "https://www.googleapis.com/auth/userinfo.profile",
  email: "https://www.googleapis.com/auth/userinfo.email",
  driveAppData: "https://www.googleapis.com/auth/drive.appdata",
  gmailSend: "https://www.googleapis.com/auth/gmail.send",
  gmailReadonly: "https://www.googleapis.com/auth/gmail.readonly",
} as const;

/**
 * The Gmail scopes (BP-03e, F-S4-02, EM-25): exactly send + read, nothing wider (no modify,
 * no compose/drafts, no full mail access). Asked later than sign-in, from the founder's click on
 * "Connect Gmail", with a plain reason (incremental consent). Only the mail adapter uses them.
 */
export const GMAIL_SCOPES: readonly string[] = Object.freeze([SCOPE.gmailSend, SCOPE.gmailReadonly]);

/**
 * What we REQUEST at sign-in (BP-01b). `email` is needed because Google's userinfo gives no
 * address without it, and the address is how the founder's mailbox and approvals are bound (D270).
 */
export const SIGNIN_REQUEST_SCOPES = [SCOPE.profile, SCOPE.email, SCOPE.driveAppData];

/** What we ENFORCE after the token comes back (the backup-critical, declinable scope). */
export const SIGNIN_SCOPES = [SCOPE.driveAppData];

export function toScopeList(granted: string[] | string): string[] {
  if (Array.isArray(granted)) return granted;
  return granted.split(/\s+/).filter(Boolean);
}

/** Scopes in `needed` that were not granted. */
export function missingScopes(granted: string[] | string, needed: string[]): string[] {
  const have = new Set(toScopeList(granted));
  return needed.filter((s) => !have.has(s));
}

/** True only if every needed scope was granted (Google `hasGrantedAllScopes`). */
export function hasGrantedAllScopes(granted: string[] | string, needed: string[]): boolean {
  return missingScopes(granted, needed).length === 0;
}
