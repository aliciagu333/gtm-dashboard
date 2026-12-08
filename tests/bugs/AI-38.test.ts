// AI-38 (BP-07): every factual sentence references an evidence id; a claim without one fails the
// reviewer and the sentence is highlighted.
import { describe, expect, it } from "vitest";
import { reviewDraft } from "@/lib/agents/reviewer";
import { goodDraft, e3Proof, scriptedAgents, reviewerVerdict } from "../support/drafting";

describe("AI-38 unsupported claim fails review and is highlighted", () => {
  it("the unsourced sentence is named in the hold", async () => {
    const d = goodDraft();
    d.sentences.splice(1, 0, { text: "Their revenue doubled to $40M last year.", claim_ids: [] });
    const r = await reviewDraft({ doc: d, proof: e3Proof(), call: scriptedAgents({ reviewer: [reviewerVerdict()] }).call });
    expect(r.status).toBe("hold");
    expect(r.highlights).toContainEqual(expect.objectContaining({ sentence: 1, reason: expect.stringMatching(/unverified|source/i) }));
  });
});
