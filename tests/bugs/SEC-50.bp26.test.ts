// SEC-50 re-test for BP-26 (D591): Outlook adds exactly login.microsoftonline.com (MSAL popup) and
// graph.microsoft.com (the Outlook adapter) to connect-src; nothing else widens, no wildcard. The
// XSS payload / CSP-report-count-0 e2e with MSAL loaded is in tests/e2e/bp-26-sending-extras.spec.ts.
import { describe, expect, it } from "vitest";
import { CONNECT_SRC, cspDirectives } from "@/lib/app/security-headers";

describe("SEC-50 (BP-26): the two Microsoft hosts, and only those, are allowed", () => {
  it("connect-src includes both Microsoft hosts exactly once and is otherwise unchanged in size", () => {
    expect(CONNECT_SRC.filter((h) => h === "https://login.microsoftonline.com")).toHaveLength(1);
    expect(CONNECT_SRC.filter((h) => h === "https://graph.microsoft.com")).toHaveLength(1);
    expect(CONNECT_SRC).toHaveLength(9);
    expect(CONNECT_SRC.filter((h) => /microsoft|office|live\.com|outlook/.exec(h))).toHaveLength(2);
  });

  it("no wildcard and no new frame or script source for sign-in", () => {
    const d = cspDirectives();
    for (const k of Object.keys(d)) expect(d[k].join(" ")).not.toContain("*");
    // D597: BP-32 (D652) frames Google's picker; BP-26's popup sign-in adds no frame of its own.
    expect(d["frame-src"].join(" ")).not.toMatch(/microsoft|msauth|msftauth/);
    expect(d["script-src"].join(" ")).not.toMatch(/microsoft/);
  });
});
