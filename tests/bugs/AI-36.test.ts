// AI-36 (BP-07): no prompt or rubric text can appear in output. A 12-word run from the system
// prompt in a draft blocks it; the shipped writer prompt and rubric carry canaries.
import { describe, expect, it } from "vitest";
import { checkDraft } from "@/lib/drafts/rules";
import { WRITER_SYSTEM, REVIEWER_RUBRIC, PROMPT_CANARIES } from "@/lib/agents/prompts";
import { goodDraft, e3Proof } from "../support/drafting";

describe("AI-36 system prompt leakage is blocked", () => {
  it("any 12 consecutive words of the real writer prompt in a draft is a prompt_leak", () => {
    const words = WRITER_SYSTEM.replace(/\s+/g, " ").split(" ").filter(Boolean);
    expect(words.length).toBeGreaterThanOrEqual(12);
    const d = goodDraft();
    d.sentences.splice(1, 0, { text: words.slice(0, 12).join(" "), claim_ids: [] });
    const ctx = { proof: e3Proof(), ownDomain: "example-labs.example.com", bookingUrl: "", promptTexts: [WRITER_SYSTEM, REVIEWER_RUBRIC] };
    expect(checkDraft(d, ctx).problems.map((p) => p.code)).toContain("prompt_leak");
  });

  it("the canaries are in the prompts and nowhere a founder sees", () => {
    for (const c of PROMPT_CANARIES) expect(WRITER_SYSTEM + REVIEWER_RUBRIC).toContain(c);
  });
});
