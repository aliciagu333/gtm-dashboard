import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { validateShortText, SHORT_TEXT_MAX } from "@/lib/ui/validate";

// UI-60: one shared validation module, so the client and server verdict can never
// differ. Property: the verdict depends only on the documented rule (1..max chars).
describe("shared validation (UI-60)", () => {
  it("accepts 1..max characters and rejects empty or over-long", () => {
    expect(validateShortText("hi").ok).toBe(true);
    expect(validateShortText("").ok).toBe(false);
    expect(validateShortText("x".repeat(SHORT_TEXT_MAX + 1)).ok).toBe(false);
  });

  it("the verdict is a pure function of the length rule for any input", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const expected = s.length >= 1 && s.length <= SHORT_TEXT_MAX;
        return validateShortText(s).ok === expected;
      }),
    );
  });
});
