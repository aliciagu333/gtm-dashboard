import { describe, expect, it } from "vitest";
import { GALLERY_STATES, REQUIRED_STATES } from "@/components/ds/gallery-states";

// CC-13: edge states are not partial. Each gallery component declares its states
// (empty, loading, error, full, long text) so the axe/reflow tests cover each.
describe("CC-13 edge-state matrix", () => {
  it("every gallery component declares the required states", () => {
    expect(GALLERY_STATES.length).toBeGreaterThan(0);
    for (const entry of GALLERY_STATES) {
      for (const required of REQUIRED_STATES) {
        expect(entry.states, `${entry.component} missing ${required}`).toContain(required);
      }
    }
  });
});
