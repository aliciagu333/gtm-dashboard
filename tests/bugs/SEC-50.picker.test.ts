// SEC-50 (re-test at BP-32, D652): Google Picker needs exactly https://apis.google.com in script-src and
// https://docs.google.com in frame-src; nothing else and no wildcard is added, connect-src is unchanged,
// and the CI host allowlist knows docs.google.com.
import { describe, expect, it } from "vitest";
import { cspDirectives, CONNECT_SRC } from "@/lib/app/security-headers";
import { mkdtempSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { scanHosts } from "../../tooling/checks/site.mjs";

describe("SEC-50 Picker hosts only", () => {
  // D257: Google sign-in (Google Identity Services) adds its one script URL and its /gsi/ frame path;
  // the sign-in spec needs them, and the earlier expectation left sign-in unable to load (D140).
  it("script-src adds only apis.google.com and the Google sign-in script; frame-src only docs.google.com and Google sign-in; no wildcard anywhere", () => {
    const d = cspDirectives();
    const offSelf = (xs: string[]) => xs.filter((x) => x.startsWith("https://"));
    expect(offSelf(d["script-src"])).toEqual(["https://apis.google.com", "https://accounts.google.com/gsi/client"]);
    expect(d["frame-src"]).toEqual(["https://docs.google.com", "https://accounts.google.com/gsi/"]);
    expect(d["connect-src"]).toEqual(CONNECT_SRC);
    expect(d["frame-ancestors"]).toEqual(["'none'"]);
    for (const v of Object.values(d)) expect(v.join(" ")).not.toContain("*");
  });

  it("the CI host allowlist accepts docs.google.com and nothing that only looks like it", () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), "sec50-"));
    const ok = path.join(dir, "ok.ts");
    writeFileSync(ok, 'export const f = () => fetch("https://docs.google.com/picker");\n');
    expect(scanHosts([ok]).ok).toBe(true);
    const bad = path.join(dir, "bad.ts");
    writeFileSync(bad, 'export const f = () => fetch("https://docs.google.com.evil.example/x");\n');
    expect(scanHosts([bad]).ok).toBe(false);
  });
});
