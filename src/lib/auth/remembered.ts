/**
 * Who signed in on this browser (D277). The pages are separate loads, and each one forgot, so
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
/**
 * The last visit, apart from who signed in: a page that is opening writes only this. It used to
 * write the identity back, so a second tab opening while another tab signed out or deleted this
 * device kept the founder signed in there, name and address included (D281).
 */
const SEEN_KEY = "gtm.signedInSeen";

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
    const seenAtMs = Math.max(v?.seenAtMs ?? NaN, Number(localStorage.getItem(SEEN_KEY) ?? 0));
    if (!v || typeof v.email !== "string" || !v.email || !(nowMs - seenAtMs < REMEMBER_MS)) {
      forgetSignIn();
      return null;
    }
    try {
      localStorage.setItem(SEEN_KEY, String(nowMs));
    } catch {
      // Storage is full: the 30 days run from an earlier visit.
    }
    return { email: v.email, name: v.name ?? null, emailVerified: v.emailVerified === true, hd: v.hd ?? null };
  } catch {
    return null;
  }
}

export function forgetSignIn(): void {
  try {
    localStorage.removeItem(KEY);
    localStorage.removeItem(SEEN_KEY);
    sessionStorage.removeItem("gtm.setup.address"); // setup-address.ts
  } catch {
    // Nothing was stored.
  }
}
