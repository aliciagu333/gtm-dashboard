// UI-55 (BP-08): filters and the deck cursor live in URL search params, so Back shows the same
// filter and card.
import { describe, expect, it } from "vitest";
import { deckUrlState, parseDeckUrl } from "@/lib/queue/url";

describe("UI-55 deck position in the URL", () => {
  it("round-trips filter and card", () => {
    const qs = deckUrlState({ filter: "replies", card: "draft-4" });
    expect(qs).toMatch(/card=draft-4/);
    expect(parseDeckUrl(`?${qs}`)).toEqual({ filter: "replies", card: "draft-4" });
    expect(parseDeckUrl("?card=%3Cscript%3E")).toEqual({ filter: null, card: null }); // only known id shapes
  });
});
