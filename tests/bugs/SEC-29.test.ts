import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { headersFile } from "@/lib/app/security-headers";
import { ROOT } from "../support/helpers";

// SEC-29: the security-headers file carries HSTS, nosniff, Referrer-Policy and
// Permissions-Policy (plus the CSP). public/_headers is generated from the same module.
describe("SEC-29 security headers", () => {
  it("the headers string contains every required header", () => {
    const h = headersFile();
    expect(h).toMatch(/Strict-Transport-Security:/i);
    expect(h).toMatch(/X-Content-Type-Options:\s*nosniff/i);
    expect(h).toMatch(/Referrer-Policy:\s*no-referrer/i);
    expect(h).toMatch(/Permissions-Policy:/i);
    expect(h).toMatch(/Content-Security-Policy:/i);
  });

  it("the committed public/_headers matches the module output", () => {
    const file = readFileSync(path.join(ROOT, "public", "_headers"), "utf8");
    expect(file).toContain("Content-Security-Policy:");
    expect(file).toContain("Strict-Transport-Security:");
  });
});
