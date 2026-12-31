// D277 (Tier 1, sign-in): the browser remembers who signed in, so a page load does not ask again.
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

describe("remembered sign-in (D277)", () => {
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

  // Issue 225: a second tab read the sign-in, "Delete everything" (or Sign out) in the first tab
  // forgot it, and the second tab's visit then wrote the name and address back.
  it("a page that is just opening never brings back what another tab forgets", () => {
    rememberSignIn(who, T);
    const real = localStorage.getItem;
    vi.stubGlobal("localStorage", {
      ...localStorage,
      getItem: (k: string) => {
        const v = real(k);
        store.delete("gtm.signedIn"); // the other tab, right after this read
        return v;
      },
    });
    readRememberedSignIn(T + 1000);
    expect([...store.values()].join()).not.toContain(who.email);
    expect([...store.values()].join()).not.toContain(who.name);
    expect(readRememberedSignIn(T + 2000)).toBeNull();
  });

  it("still knows who signed in when the browser refuses to save the visit", () => {
    rememberSignIn(who, T);
    vi.stubGlobal("localStorage", { ...localStorage, setItem: () => { throw new Error("QuotaExceededError"); } });
    expect(readRememberedSignIn(T + 1000)).toEqual(who);
  });

  it("also forgets the address setup kept for this tab", () => {
    const tab = new Map([["gtm.setup.address", who.email]]);
    vi.stubGlobal("sessionStorage", { removeItem: (k: string) => void tab.delete(k) });
    forgetSignIn();
    expect(tab.size).toBe(0);
  });
});
