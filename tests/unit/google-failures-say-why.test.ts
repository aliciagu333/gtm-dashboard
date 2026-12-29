import { describe, expect, it } from "vitest";
import { interpretTokenResponse } from "../../src/lib/auth/signin";
import { interpretGmailConsent } from "../../src/lib/mail/consent";
import { gmailSetupProblem } from "../../src/lib/mail/gmail";

// D279 (Alicia, live: "signing into gmail didn't work"): a failure must say what happened, so
// the founder knows what to press and a screenshot is enough to fix it.
const opts = { nowMs: 0, neededScopes: [] as string[] };

describe("a Google failure says why", () => {
  it("a closed Google window names the two screens that make people close it", () => {
    const r = interpretTokenResponse({ type: "popup_closed", message: "Popup window closed" }, opts);
    expect(r).toMatchObject({ ok: false, code: "popup_closed" });
    if (!r.ok) expect(r.message).toMatch(/closed.*Advanced.*test user/is);
  });

  it("any other refusal carries Google's own code, on sign-in and on Connect Gmail", () => {
    const signIn = interpretTokenResponse({ error: "invalid_client", error_description: "The OAuth client was not found." }, opts);
    const gmail = interpretGmailConsent({ error: "access_denied" }, { nowMs: 0, accountEmail: null });
    if (!signIn.ok) expect(signIn.message).toContain("(Google said: invalid_client)");
    if (!gmail.ok) expect(gmail.message).toContain("(Google said: access_denied)");
  });

  it("never echoes anything but a short code", () => {
    const r = interpretTokenResponse({ error: "<img src=x>" }, opts);
    if (!r.ok) expect(r.message).not.toContain("<img");
  });

  it("a Google script that could not load is said plainly", () => {
    const r = interpretTokenResponse({ type: "script_failed" }, opts);
    if (!r.ok) expect(r.message).toMatch(/couldn't load/);
  });

  it("the Gmail API being switched off is named, with where to switch it on", () => {
    const detail = "Gmail API has not been used in project 1 before or it is disabled. PERMISSION_DENIED accessNotConfigured SERVICE_DISABLED";
    expect(gmailSetupProblem({ ok: false, code: "bad_request", message: "x", detail })).toMatch(/console\.cloud\.google\.com\/apis\/library\/gmail\.googleapis\.com/);
    expect(gmailSetupProblem({ ok: false, code: "network", message: "x" })).toBeNull();
    expect(gmailSetupProblem({ ok: true, data: {} })).toBeNull();
  });
});
