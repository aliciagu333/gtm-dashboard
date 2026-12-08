// EM-66 re-test for BP-07 (home BP-16): times in drafts come from slots in the recipient's zone,
// with the zone named; the writer lint flags bare times.
import { describe, expect, it } from "vitest";
import { checkDraft } from "@/lib/drafts/rules";
import { goodDraft, e3Proof } from "../support/drafting";

const ctx = { proof: e3Proof(), ownDomain: "", bookingUrl: "", promptTexts: [] };

describe("EM-66 no bare times in drafts", () => {
  it("'Tuesday at 3pm' is flagged; 'Tuesday 3 pm London time' is fine", () => {
    const bare = goodDraft();
    bare.sentences.splice(1, 0, { text: "Could we talk Tuesday at 3pm?", claim_ids: [] });
    expect(checkDraft(bare, ctx).problems.map((p) => p.code)).toContain("bare_time");
    const zoned = goodDraft();
    zoned.sentences.splice(1, 0, { text: "Would Tuesday 3 pm London time suit?", claim_ids: [] });
    expect(checkDraft(zoned, ctx).problems.map((p) => p.code)).not.toContain("bare_time");
  });
});
