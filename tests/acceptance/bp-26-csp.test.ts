// BP-26 acceptance (tests-first, tests-ahead draft): the CSP and the CI request allowlist gain
// exactly the two Microsoft hosts Outlook needs (D591, SEC-50 re-test), only the Outlook adapter may
// call them (scope lint), and MSAL is a pinned, approved dependency (CC-07, D127). The SEC-50 e2e
// with MSAL loaded is in tests/e2e/bp-26-sending-extras.spec.ts.
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { CONNECT_SRC, cspDirectives } from "@/lib/app/security-headers";
import { scanHosts } from "../../tooling/checks/site.mjs";

const BEFORE = [
  "'self'",
  "https://api.anthropic.com",
  "https://accounts.google.com",
  "https://apis.google.com",
  "https://oauth2.googleapis.com",
  "https://www.googleapis.com",
  "https://dns.google",
];
const MICROSOFT = ["https://login.microsoftonline.com", "https://graph.microsoft.com"];

let tmp: string | null = null;
afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = null;
});

function tree(files: Record<string, string>): string {
  tmp = mkdtempSync(path.join(os.tmpdir(), "bp26-hosts-"));
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(tmp, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  return tmp;
}

describe("BP-26 CSP and allowlists (D591, SEC-50 re-test)", () => {
  it("connect-src is the earlier list plus exactly the two Microsoft hosts, no wildcard", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "CSP and CI allowlist contain exactly the two Microsoft hosts, no wildcard"
    expect([...CONNECT_SRC].sort()).toEqual([...BEFORE, ...MICROSOFT].sort());
    const joined = cspDirectives()["connect-src"].join(" ");
    expect(joined).not.toContain("*");
    expect(joined).not.toMatch(/microsoft\.com\/|office\.com|live\.com|outlook\.com/);
  });

  it("the popup flow needs no frame-src change: frame-src stays none, and Trusted Types stay on", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "MSAL.js, authorization code with PKCE, popup"
    const d = cspDirectives();
    // D597: BP-32 (D652) frames Google's picker; BP-26's popup sign-in adds no frame of its own.
    expect(d["frame-src"].join(" ")).not.toMatch(/microsoft|msauth|msftauth/);
    expect(d["require-trusted-types-for"]).toEqual(["'script'"]);
    expect(d["script-src"].join(" ")).not.toMatch(/microsoft|msauth|msftauth/);
  });

  it("the CI request allowlist accepts the two hosts from the Outlook adapter only, and still refuses other Microsoft hosts", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "the scope lint lets only the Outlook adapter call them"
    const call = (host: string) => `export const go = () => fetch("https://${host}/v1.0/me/sendMail");\n`;
    const okDir = tree({
      "src/lib/mail/outlook.ts": call("graph.microsoft.com"),
      "src/lib/auth/microsoft.ts": call("login.microsoftonline.com"),
    });
    expect(scanHosts([okDir]).violations).toEqual([]);
    rmSync(okDir, { recursive: true, force: true });
    const badDir = tree({
      "src/lib/replies/sneaky.ts": call("graph.microsoft.com"),
      "src/lib/mail/outlook.ts": call("outlook.office.com"),
    });
    const v = scanHosts([badDir]).violations.join("\n");
    expect(v).toMatch(/sneaky\.ts.*graph\.microsoft\.com/);
    expect(v).toMatch(/outlook\.office\.com/);
  });

  it("MSAL is one pinned, approved dependency (CC-07, D127)", () => {
    // @spec: prompts/BP-26-sending-reply-extras.md "MSAL is a new pinned dependency (release-age and allowlist rules, CC-07, D127)."
    const pkg = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")) as { dependencies: Record<string, string> };
    const v = pkg.dependencies["@azure/msal-browser"];
    expect(v).toMatch(/^\d+\.\d+\.\d+$/);
    const approved = JSON.parse(readFileSync(path.join(ROOT, "tooling", "approved-packages.json"), "utf8")) as { approved: string[] };
    expect(approved.approved).toContain("@azure/msal-browser");
  });
});
