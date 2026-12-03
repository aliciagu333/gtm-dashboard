// SEC-12: open redirect after Google sign-in / restore / a ?next= parameter (browser-first,
// D132). The token popup has no redirect URI; the only return-to is an in-app path, which
// must resolve to the same origin or fall back to "/". Property-style payload list.
import { describe, it, expect } from "vitest";
import { safeNext } from "../../src/lib/auth/redirect";

const PAYLOADS = [
  "//evil.com",
  "/\\evil.com",
  "https:evil.com",
  "%2F%2Fevil.com",
  "%2f%2fevil.com",
  "/\tevil.com".replace("\t", "\t"),
  "\\/evil.com",
  "http://evil.com",
  "//evil.com/\\path",
];

describe("SEC-12 return-to path never leaves the origin", () => {
  it("every off-origin payload lands on / (same origin)", () => {
    for (const p of PAYLOADS) {
      expect(safeNext(p), `payload ${JSON.stringify(p)}`).toBe("/");
    }
  });

  it("a legitimate same-origin path survives unchanged", () => {
    expect(safeNext("/data")).toBe("/data");
  });
});
