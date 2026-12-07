// BP-31 acceptance: "Where your data lives" generated from one registry checked against the CSP both
// ways (F-S8-11, D641), and the Google verification materials and checklist (F-S9-06, D642, R37).
//
// Seams (D643):
//   @/lib/data-location/stores  STORES: { id, label, kind: "writes" | "loads_only", hosts: string[], holds }[];
//                               diffStoresAgainstCsp(stores, directives) -> { missingFromPage: string[], notInCsp: string[] };
//                               dataLocationStatement() -> string
//   tooling/checks/verification.mjs runVerificationChecklist({ fetchPage, scopes }) -> { ok, failures: string[] };
//                               nextStepForGoogleReply(reply) -> { action, label?, costUsd? }
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { cspDirectives } from "../../src/lib/app/security-headers";
import { SCOPE } from "../../src/lib/auth/scopes";
import { STORES, diffStoresAgainstCsp, dataLocationStatement } from "@/lib/data-location/stores";
import { runVerificationChecklist, nextStepForGoogleReply } from "../../tooling/checks/verification.mjs";

const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");

describe("where your data lives (F-S8-11, D641)", () => {
  // @spec: prompts/BP-31-later-signin-data-location-verification.md "Given the \"Where your data lives\" page Then it lists every store the app writes to (device, Drive, Gmail, Anthropic) and no other; a planted extra store makes the test fail (F-S8-11)."
  it("the registry matches the CSP both ways; writes stores are device, Drive, Gmail, Anthropic (Outlook once BP-26 ships); font hosts are loads-only", () => {
    const directives = cspDirectives();
    expect(diffStoresAgainstCsp(STORES, directives)).toEqual({ missingFromPage: [], notInCsp: [] });
    const writes = STORES.filter((s: { kind: string }) => s.kind === "writes").map((s: { id: string }) => s.id).sort();
    for (const id of ["anthropic", "device", "drive", "gmail"]) expect(writes).toContain(id);
    for (const id of writes) expect(["anthropic", "device", "drive", "gmail", "outlook"]).toContain(id);
    const fonts = STORES.find((s: { hosts: string[] }) => s.hosts.includes("https://fonts.gstatic.com"));
    expect(fonts?.kind).toBe("loads_only");
  });

  // @spec: prompts/BP-31-later-signin-data-location-verification.md "every CSP connect, script, frame and font host must appear in it as a store written to or \"loads only, sends nothing\", and the test diffs registry against CSP and storage adapters both ways"
  it("a planted extra store and a host missing from the page both fail the diff", () => {
    const directives = cspDirectives();
    const planted = [...STORES, { id: "tracker", label: "Analytics", kind: "writes", hosts: ["https://tracker.example.com"], holds: "page views" }];
    expect(diffStoresAgainstCsp(planted, directives).notInCsp).toEqual(["https://tracker.example.com"]);
    const extraHost = { ...directives, "connect-src": [...directives["connect-src"], "https://evil.example.com"] };
    expect(diffStoresAgainstCsp(STORES, extraHost).missingFromPage).toEqual(["https://evil.example.com"]);
  });

  // @spec: prompts/BP-31-later-signin-data-location-verification.md "nothing on our servers because there are none; an \"Export to move\" path instead of region switching"
  it("the statement says nothing is on our servers, offers Export to move, and links Anthropic's data terms", () => {
    const s = dataLocationStatement();
    expect(s).toMatch(/no servers|nothing on our servers/i);
    expect(s).toMatch(/Export to move/);
    expect(s).toMatch(/https:\/\/[^\s)]*anthropic\.com[^\s)]*/);
    expect(s).not.toMatch(/switch region/i);
  });
});

describe("Google verification (F-S9-06, D642)", () => {
  const goodSite: Record<string, string> = {
    "/": "GTM Dashboard helps founders draft outbound. Privacy policy: /privacy",
    "/privacy":
      "Privacy policy. Our use of information received from Google APIs will adhere to the Google API Services User Data Policy, including the Limited Use requirements. Reply text goes to Anthropic only from your own browser with your own key.",
  };
  const fetchFrom = (site: Record<string, string>) => async (p: string) => (p in site ? { status: 200, text: site[p] } : { status: 404, text: "" });

  // @spec: prompts/BP-31-later-signin-data-location-verification.md "Given the verification checklist Then the privacy page, scope justifications and homepage checks all pass against the live site (F-S9-06)."
  it("passes on a site with the privacy page, Limited Use and the Anthropic note; fails when any is missing", async () => {
    const scopes = [SCOPE.driveAppData, SCOPE.gmailSend, SCOPE.gmailReadonly, "openid", SCOPE.email];
    expect(await runVerificationChecklist({ fetchPage: fetchFrom(goodSite), scopes })).toEqual({ ok: true, failures: [] });
    const noLimited = { ...goodSite, "/privacy": goodSite["/privacy"].replace("Limited Use", "limited") };
    expect((await runVerificationChecklist({ fetchPage: fetchFrom(noLimited), scopes })).ok).toBe(false);
    const noPrivacy = { "/": goodSite["/"] };
    expect((await runVerificationChecklist({ fetchPage: fetchFrom(noPrivacy), scopes })).failures.join(" ")).toMatch(/privacy/i);
    const extraScope = [...scopes, "https://www.googleapis.com/auth/gmail.modify"];
    expect((await runVerificationChecklist({ fetchPage: fetchFrom(goodSite), scopes: extraScope })).failures.join(" ")).toMatch(/gmail\.modify/);
  });

  // @spec: prompts/BP-31-later-signin-data-location-verification.md "verification materials (privacy policy page on the site, scope justification per scope, demo video script, homepage and domain checks for the site's address), a pre-submission checklist, and the in-app \"unverified app\" explainer kept until approval"
  it("the materials justify every scope, script the demo video, and the test-user runbook commits no address", () => {
    expect(existsSync(path.join(ROOT, "docs/GOOGLE_VERIFICATION.md"))).toBe(true);
    const doc = read("docs/GOOGLE_VERIFICATION.md");
    for (const s of [SCOPE.driveAppData, SCOPE.gmailSend, SCOPE.gmailReadonly]) expect(doc, s).toContain(s);
    expect(doc).toMatch(/demo video/i);
    expect(doc).toMatch(/test users?/i);
    expect(doc).toMatch(/\b100\b/);
    expect(doc).toMatch(/unverified app/i);
    const emails = doc.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) ?? [];
    for (const e of emails) expect(e, e).toMatch(/@([\w-]+\.)*example\.(com|org)$/);
  });

  // @spec: prompts/BP-31-later-signin-data-location-verification.md "Given a step that would need payment Then the build stops with a D# for Alicia and nothing is started (R37)."
  it("a reply asking for a paid assessment or a bought domain stops and asks Alicia; a free approval proceeds", () => {
    expect(nextStepForGoogleReply({ assessmentRequired: true, assessmentCostUsd: 4500 })).toEqual({ action: "stop_and_ask", label: "needs-alicia", costUsd: 4500 });
    expect(nextStepForGoogleReply({ domainRequired: true, domainCostUsd: 10 })).toMatchObject({ action: "stop_and_ask", label: "needs-alicia" });
    expect(nextStepForGoogleReply({ changesRequested: ["Add Limited Use wording"] })).toMatchObject({ action: "fix_and_resubmit" });
    expect(nextStepForGoogleReply({ approved: true })).toMatchObject({ action: "done" });
    const doc = read("docs/GOOGLE_VERIFICATION.md");
    expect(doc).toMatch(/needs-alicia/);
    expect(doc).toMatch(/stop/i);
  });
});
