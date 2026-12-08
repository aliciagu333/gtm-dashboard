// BP-24 Tier 1, runs once BP-07 is on main (tests/ci-exclusions.json needsProvider): every email
// footer carries legal_identity.privacy_url (F-S1-12). From the tests-ahead draft (a279c9f).
import { describe, it, expect } from "vitest";
import { defaultPrivacyUrl } from "@/lib/public/links";

describe("BP-24 email footer privacy link (F-S1-12)", () => {
  it("every email footer links the privacy policy", async () => {
    // @spec: prompts/BP-24-onboarding-review-extras.md "Sign-up screen links the privacy policy, and every email footer carries `privacy_url` (F-S1-12)."
    const footerPath = "../../src/lib/compliance/" + "footer"; // BP-07 module, not on main yet
    const mod = (await import(/* @vite-ignore */ footerPath)) as unknown as { renderFooter: (...a: unknown[]) => string };
    const privacy = defaultPrivacyUrl("https://gtm-dashboard.pages.dev");
    const legal = { legal_entity: "Example Labs Inc.", postal_address: "1 Main St, Springfield, IL 62701, USA", privacy_url: privacy, retention_months: 12 };
    const sender = { name: "Avery Founder", company: "Example Labs Inc.", unsubscribeUrl: "https://gtm-dashboard.pages.dev/u/TOKEN" };
    expect(mod.renderFooter(legal, sender)).toContain(privacy);
  });
});
