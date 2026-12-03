import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/lib/ui/contrast";

// UI-75: the focus indicator contrast is >= 3:1. The focus ring token is solid blue
// #1201ff (D99), which is 8.5:1 on white — far above the floor.
describe("UI-75 focus indicator contrast", () => {
  it("the focus-ring blue clears the 3:1 non-text floor on white and on smoke", () => {
    expect(contrastRatio("#1201ff", "#ffffff")).toBeGreaterThanOrEqual(3);
    expect(contrastRatio("#1201ff", "#f6f6f6")).toBeGreaterThanOrEqual(3);
  });
});
