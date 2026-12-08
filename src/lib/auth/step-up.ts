/**
 * Step-up for export, workspace deletion and data-request completion (SEC-45, D562): the founder
 * must have clicked "Sign in with Google" within the last 5 minutes. The time is kept in memory
 * only, never stored; a time in the future is not trusted.
 */
export const STEP_UP_MS = 300_000;

export interface SignInMoment {
  signedInAtMs: number | null;
  nowMs: number;
}

export function recentSignIn(s: SignInMoment): boolean {
  if (s.signedInAtMs === null || !Number.isFinite(s.signedInAtMs)) return false;
  const age = s.nowMs - s.signedInAtMs;
  return age >= 0 && age <= STEP_UP_MS;
}

export const NEEDS_SIGN_IN_MESSAGE = "For your safety, sign in with Google again first. Then try again within 5 minutes.";
