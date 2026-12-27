/**
 * Who signed in on this browser (D271). The pages are separate loads, and each one forgot, so
 * leaving setup or reloading asked the founder to sign in again. Only the identity is kept; Google
 * tokens stay in memory (GC-G4), so sending and backup still ask Google with a click. Sign out,
 * disconnect and delete forget it, and so do 30 days without a visit.
 */
export interface RememberedSignIn {
  email: string;
  name: string | null;
  emailVerified: boolean;
  hd: string | null;
}

export const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const KEY = "gtm.signedIn";

export function rememberSignIn(who: RememberedSignIn, nowMs: number): void {
  if (!who.email) return;
  const { email, name, emailVerified, hd } = who;
  try {
    localStorage.setItem(KEY, JSON.stringify({ email, name, emailVerified, hd, seenAtMs: nowMs }));
  } catch {
    // Storage is blocked: the founder signs in on each load, as before.
  }
}

export function readRememberedSignIn(nowMs: number): RememberedSignIn | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as (RememberedSignIn & { seenAtMs: number }) | null;
    if (!v || typeof v.email !== "string" || !v.email || !(nowMs - v.seenAtMs < REMEMBER_MS)) {
      forgetSignIn();
      return null;
    }
    const who = { email: v.email, name: v.name ?? null, emailVerified: v.emailVerified === true, hd: v.hd ?? null };
    rememberSignIn(who, nowMs);
    return who;
  } catch {
    return null;
  }
}

export function forgetSignIn(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}
