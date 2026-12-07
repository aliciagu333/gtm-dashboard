// UI-45 (BP-08): after a verdict focus moves to the next card's heading (tabIndex -1), or to the
// deck container when the deck is empty.
import { describe, expect, it } from "vitest";
import { nextFocusTarget } from "@/lib/queue/focus";

describe("UI-45 focus after a card leaves", () => {
  it("card 2 of 5 leaves -> card 3's heading; last card leaves -> the deck", () => {
    const ids = ["c1", "c2", "c3", "c4", "c5"];
    expect(nextFocusTarget(ids, "c2")).toEqual({ kind: "heading", id: "c3" });
    expect(nextFocusTarget(ids, "c5")).toEqual({ kind: "heading", id: "c4" });
    expect(nextFocusTarget(["c1"], "c1")).toEqual({ kind: "deck" });
  });
});
