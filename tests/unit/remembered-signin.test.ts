// D271 (Tier 1, sign-in): the browser remembers who signed in, so a page load does not ask again.
// It never holds a Google token (GC-G4).
import { describe, it, expect, beforeEach, vi } from "vitest";
import { rememberSignIn, readRememberedSignIn, forgetSignIn, REMEMBER_MS } from "@/lib/auth/remembered";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
});

const who = { email: "founder@gmail.com", name: "Lane Founder", emailVerified: true, hd: null };
const T = 1_800_000_000_000;

describe("remembered sign-in (D271)", () => {
  it("returns who signed in, and keeps nothing but their identity", () => {
    rememberSignIn({ ...who, accessToken: "ya29.secret" } as typeof who, T);
    expect(readRememberedSignIn(T + 1000)).toEqual(who);
    expect([...store.values()].join()).not.toContain("ya29");
  });

  it("is forgotten on sign out", () => {
    rememberSignIn(who, T);
    forgetSignIn();
    expect(readRememberedSignIn(T)).toBeNull();
  });

  it("ends after 30 days without a visit, and each visit starts the 30 days again", () => {
    rememberSignIn(who, T);
    expect(readRememberedSignIn(T + REMEMBER_MS - 1)).not.toBeNull();
    expect(readRememberedSignIn(T + 2 * REMEMBER_MS - 2)).not.toBeNull();
    expect(readRememberedSignIn(T + 4 * REMEMBER_MS)).toBeNull();
    expect(store.size).toBe(0);
  });

  it("ignores a missing address or a damaged entry", () => {
    rememberSignIn({ ...who, email: "" }, T);
    expect(readRememberedSignIn(T)).toBeNull();
    store.set("gtm.signedIn", "{not json");
    expect(readRememberedSignIn(T)).toBeNull();
  });
});
