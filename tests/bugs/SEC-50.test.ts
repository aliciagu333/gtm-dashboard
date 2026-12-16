import { describe, expect, it } from "vitest";
import { cspDirectives, CONNECT_SRC } from "@/lib/app/security-headers";

// SEC-50: a strict CSP whose connect-src allows only the site, Anthropic, Google
// sign-in/APIs and dns.google — so stolen key exfiltration has nowhere to go.
// D591 (BP-26 tests-first): the specs require Outlook, so exactly two Microsoft hosts are added,
// login.microsoftonline.com (MSAL popup sign-in) and graph.microsoft.com (the Outlook adapter); no
// wildcard, frame-src unchanged. The test follows the spec, not the code.
describe("SEC-50 network allowlist blocks key exfiltration", () => {
  it("connect-src is exactly the documented allowlist", () => {
    const d = cspDirectives();
    expect(d["connect-src"]).toEqual(CONNECT_SRC);
    const joined = CONNECT_SRC.join(" ");
    expect(joined).toContain("'self'");
    expect(joined).toContain("https://api.anthropic.com");
    expect(joined).toContain("https://dns.google");
  });

  it("allows no off-list host and no wildcard", () => {
    const joined = cspDirectives()["connect-src"].join(" ");
    expect(joined).not.toContain("*");
    expect(joined).not.toContain("attacker");
    for (const host of CONNECT_SRC) {
      if (host === "'self'") continue;
      expect(host).toMatch(/^https:\/\/(api\.anthropic\.com|dns\.google|accounts\.google\.com|apis\.google\.com|oauth2\.googleapis\.com|www\.googleapis\.com|login\.microsoftonline\.com|graph\.microsoft\.com)$/);
    }
  });
});
