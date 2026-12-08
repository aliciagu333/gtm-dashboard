// UI-61 (BP-07): one shared counting function (Intl.Segmenter) for the on-screen counter and the
// action wrapper's check.
import { describe, expect, it } from "vitest";
import { countWords } from "@/lib/drafts/words";
import { checkDraft } from "@/lib/drafts/rules";
import { goodDraft, e3Proof } from "../support/drafting";

describe("UI-61 counter and check agree", () => {
  it("10 emoji families count as 10 on screen and in the rule check", () => {
    const fam = "👨‍👩‍👧";
    const text = Array(10).fill(fam).join(" ");
    expect(countWords(text)).toBe(10);
    const d = goodDraft();
    const r = checkDraft(d, { proof: e3Proof(), ownDomain: "", bookingUrl: "", promptTexts: [] });
    expect(r.wordCount).toBe(countWords([d.greeting, ...d.sentences.map((s) => s.text), d.signoff].join(" ")));
  });
});
