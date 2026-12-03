/**
 * The Google access token (ARCHITECTURE_V2_INTEGRITY §5). Lives in memory only — never
 * written to the database, a backup, a log or local storage (SEC-19, SEC-52, GC-G4). The
 * browser token lasts ~1 hour and can be renewed only from a user click, so the app tracks
 * expiry and, 5 minutes before, offers a one-click "Keep connected".
 */
export interface GoogleToken {
  accessToken: string;
  scopes: string[];
  email: string;
  expiresAtMs: number;
}

/** Renew this long before expiry (ARCHITECTURE_V2_INTEGRITY §5). */
export const RENEW_BEFORE_MS = 5 * 60 * 1000;

export function isExpiredToken(token: GoogleToken, atMs: number): boolean {
  return atMs >= token.expiresAtMs;
}

/** True once the token is within RENEW_BEFORE_MS of expiry (show "Keep connected"). */
export function needsRenewal(token: GoogleToken, atMs: number): boolean {
  return atMs >= token.expiresAtMs - RENEW_BEFORE_MS;
}
