// WEB-22 re-test for BP-07: a claim chip on a non-English source reads "translated", and the
// writer may paraphrase it only with the original quote attached.
import { describe, expect, it } from "vitest";
import { sentenceChips } from "@/lib/drafts/claims";
import { goodDraft, T0 } from "../support/drafting";

describe("WEB-22 translated chips", () => {
  it("a German card shows 'translated' with the original quote", () => {
    const d = goodDraft();
    d.cards[1].lang = "de";
    d.cards[1].quote = "wir stellen Support-Ingenieure ein";
    const chip = sentenceChips(d, { nowMs: T0 })[0].find((c) => c.claimId === d.cards[1].id)!;
    expect(chip.label).toBe("translated");
    expect(chip.originalQuote).toBe("wir stellen Support-Ingenieure ein");
  });
});
