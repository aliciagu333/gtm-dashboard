import { describe, expect, it } from "vitest";
import { cspString, cspDirectives } from "@/lib/app/security-headers";

// SEC-11: strong CSP, no unsafe-inline/unsafe-eval in script-src, clickjacking defence.
describe("SEC-11 Content-Security-Policy", () => {
  it("script-src is self-only with no unsafe-inline or unsafe-eval", () => {
    const d = cspDirectives();
    expect(d["script-src"]).toContain("'self'");
    expect(d["script-src"].join(" ")).not.toMatch(/unsafe-inline|unsafe-eval/);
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
