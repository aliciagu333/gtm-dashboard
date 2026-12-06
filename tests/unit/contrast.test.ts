import { describe, expect, it } from "vitest";
import { contrastRatio } from "@/lib/ui/contrast";

// UI-75: the focus indicator and text pairs meet contrast. The focus ring token is
// solid blue #1201ff (STYLE_TOKENS D99: 8.5:1 on white); a focus indicator needs >=3:1.
describe("contrast ratios (UI-75)", () => {
  it("computes a known ratio (black on white = 21)", () => {
    expect(Math.round(contrastRatio("#000000", "#ffffff"))).toBe(21);
  });

  it("the focus-ring blue on white clears the 3:1 non-text floor and 4.5:1 text floor", () => {
    const r = contrastRatio("#1201ff", "#ffffff");
    expect(r).toBeGreaterThanOrEqual(3);
    expect(r).toBeGreaterThanOrEqual(4.5);
  });

  it("flags the known-too-low pair (#999999 on white is not text contrast)", () => {
    expect(contrastRatio("#999999", "#ffffff")).toBeLessThan(4.5);
  });
});
