import { describe, expect, it } from "vitest";
import { cspString, cspDirectives } from "@/lib/app/security-headers";
import { TRUSTED_TYPES_POLICY } from "@/lib/app/trusted-types";

// SEC-11: strong CSP, no unsafe-inline/unsafe-eval in script-src, clickjacking defence.
describe("SEC-11 Content-Security-Policy", () => {
  it("script-src is self-only with no unsafe-inline and no JS unsafe-eval", () => {
    const d = cspDirectives();
    expect(d["script-src"]).toContain("'self'");
    expect(d["script-src"]).not.toContain("'unsafe-inline'");
    // 'unsafe-eval' (JS eval, new Function) stays out; 'wasm-unsafe-eval' is a different,
    // narrower token the browser-held database needs, and is allowed on purpose (D191).
    expect(d["script-src"]).not.toContain("'unsafe-eval'");
    expect(d["script-src"].filter((t) => t !== "'wasm-unsafe-eval'").join(" ")).not.toMatch(/unsafe-inline|unsafe-eval/);
  });

  it("allows exactly what the browser-held database needs: wasm compilation, and workers only from this site (D191)", () => {
    const d = cspDirectives();
    expect(d["script-src"]).toContain("'wasm-unsafe-eval'");
    expect(d["worker-src"]).toEqual(["'self'"]);
  });

  it("sets object-src none, base-uri self and frame-ancestors none (anti-clickjack)", () => {
    const s = cspString();
    expect(s).toContain("object-src 'none'");
    expect(s).toContain("base-uri 'self'");
    expect(s).toContain("frame-ancestors 'none'");
  });

  it("restricts images to self (and data:) so a markdown image cannot exfiltrate", () => {
    const d = cspDirectives();
    expect(d["img-src"]).toContain("'self'");
    expect(d["img-src"].join(" ")).not.toContain("https://attacker");
  });
});

// D190/D192: the live site enforces Trusted Types, so the page needs a policy that lets Next's
// chunk loader set a same-origin script src and nothing else. Without it the deployed app never
// starts; with a policy that rewrites the URL it hangs for ever.
describe("SEC-11 Trusted Types policy", () => {
  function runPolicy(url: string, baseURI = "https://gtm-dashboard-df4.pages.dev/"): string {
    const calls: Record<string, (v: string) => string> = {};
    const scope = {
      window: { trustedTypes: { createPolicy: (_n: string, p: Record<string, (v: string) => string>) => Object.assign(calls, p), defaultPolicy: null }, location: { origin: new URL(baseURI).origin } },
      document: { baseURI },
      URL,
      TypeError,
    };
    new Function("window", "document", "URL", "TypeError", TRUSTED_TYPES_POLICY)(scope.window, scope.document, URL, TypeError);
    return calls.createScriptURL(url);
  }

  it("vouches for a same-origin script URL and returns it unchanged", () => {
    expect(runPolicy("/_next/static/chunks/abc.js")).toBe("/_next/static/chunks/abc.js");
    expect(runPolicy("https://gtm-dashboard-df4.pages.dev/sw.js")).toBe("https://gtm-dashboard-df4.pages.dev/sw.js");
  });

  it("refuses a script URL on any other origin", () => {
    expect(() => runPolicy("https://attacker.example/x.js")).toThrow(/blocked script URL/);
    expect(() => runPolicy("//attacker.example/x.js")).toThrow(/blocked script URL/);
  });

  it("vouches for the exact Google sign-in script URL and nothing that only looks like it (D257)", () => {
    expect(runPolicy("https://accounts.google.com/gsi/client")).toBe("https://accounts.google.com/gsi/client");
    for (const url of [
      "https://accounts.google.com/gsi/client?x=1",
      "https://accounts.google.com/other.js",
      "https://accounts.google.com.evil.example/gsi/client",
      "http://accounts.google.com/gsi/client",
    ]) {
      expect(() => runPolicy(url), url).toThrow(/blocked script URL/);
    }
  });

  it("refuses blob:, data: and javascript: URLs, even when they report this origin (D194)", () => {
    // A blob: URL made by this page has the page's own origin; only the scheme tells it apart.
    expect(new URL("blob:https://gtm-dashboard-df4.pages.dev/1234").origin).toBe("https://gtm-dashboard-df4.pages.dev");
    for (const url of ["blob:https://gtm-dashboard-df4.pages.dev/1234", "data:text/javascript,alert(1)", "javascript:alert(1)"]) {
      expect(() => runPolicy(url), url).toThrow(/blocked script URL/);
    }
  });

  it("defines no other sink: raw HTML and compiled code stay blocked", () => {
    expect(TRUSTED_TYPES_POLICY).not.toMatch(/createHTML|createScript\s*:/);
  });
});
