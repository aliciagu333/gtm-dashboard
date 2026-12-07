// EM-58 (BP-07): no open tracking and no link tracking in v1: a rendered draft has no 1x1 image,
// no HTML image at all and no redirect-wrapped link.
import { describe, expect, it } from "vitest";
import { checkDraft } from "@/lib/drafts/rules";
import { goodDraft, e3Proof } from "../support/drafting";

const ctx = { proof: e3Proof(), ownDomain: "example-labs.example.com", bookingUrl: "https://calendar.example.com/avery", promptTexts: [] };

describe("EM-58 no tracking pixel or link tracking", () => {
  for (const [name, text] of [
    ["1x1 image", '<img src="https://px.example.net/a.png" width="1" height="1" />'],
    ["markdown image", "![](https://px.example.net/a.png)"],
    ["redirect wrapper", "https://www.google.com/url?q=https://example-labs.example.com"],
    ["utm click id", "https://example-labs.example.com/?utm_source=gtm&mc_cid=123"],
  ] as const) {
    it(`flags ${name}`, () => {
      const d = goodDraft();
      d.sentences.splice(1, 0, { text, claim_ids: [] });
      expect(checkDraft(d, ctx).problems.map((p) => p.code)).toContain("tracking");
    });
  }
});
