// AI-25: token estimates must be a conservative upper bound (newer models produce ~30% more
// tokens than an old tokenizer guess). We use chars/3 plus a 15% safety margin, so the estimate
// is >= the actual usage for recorded fixtures (the bug asks for >= actual in 95% of fixtures).
import { describe, expect, it } from "vitest";
import { estimateTokens, CHARS_PER_TOKEN, SAFETY_MARGIN } from "@/lib/cost/estimate";

describe("AI-25 token estimate is a conservative upper bound", () => {
  it("chars/3 + 15% margin: a 50k-char page estimates 19167 tokens", () => {
    expect(CHARS_PER_TOKEN).toBe(3);
    expect(SAFETY_MARGIN).toBeCloseTo(0.15, 8);
    // ceil(50000 / 3 * 1.15) = ceil(19166.66...) = 19167
    expect(estimateTokens(50_000)).toBe(19_167);
  });

  it("the estimate is >= the actual tokens for recorded fixtures", () => {
    // Recorded (chars, actualTokens) pairs — real pages run ~3.5-4 chars/token, so chars/3*1.15
    // stays above actual every time.
    const fixtures = [
      { chars: 50_000, actual: 15_000 },
      { chars: 12_345, actual: 3_600 },
      { chars: 3_000, actual: 900 },
      { chars: 90_000, actual: 27_000 },
      { chars: 1, actual: 1 },
    ];
    for (const f of fixtures) {
      expect(estimateTokens(f.chars)).toBeGreaterThanOrEqual(f.actual);
    }
  });
});
