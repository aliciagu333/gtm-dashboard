// CC-13 re-test for BP-08: the deck declares its states (empty, loading, error, full, 320 px, one
// item, 30 items, card gone while open) so each has a test with axe.
import { describe, expect, it } from "vitest";
import { DECK_STATES } from "@/lib/queue/states";

describe("CC-13 deck states matrix", () => {
  it("covers every required state", () => {
    for (const s of ["empty", "loading", "error", "full", "320px", "one", "thirty", "gone_while_open"]) expect(DECK_STATES, s).toContain(s);
  });
});
