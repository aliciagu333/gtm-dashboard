import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { validateShortText, SHORT_TEXT_MAX } from "@/lib/ui/validate";

// UI-60: one shared validation module means the client and server verdict can never
// diverge. Property: the verdict is exactly the documented length rule.
describe("UI-60 shared validation verdict", () => {
  it("accepts 1..max and rejects empty / over-long for any input", () => {
    fc.assert(
      fc.property(fc.string(), (s) => validateShortText(s).ok === (s.length >= 1 && s.length <= SHORT_TEXT_MAX)),
    );
  });
});
