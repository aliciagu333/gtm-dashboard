import { describe, expect, it } from "vitest";
import { term, DEFAULT_TERMS, PLAIN_TERMS } from "@/lib/ui/terms";

// UI_COPY.md §3 rule 10: a term dictionary so plain-language mode (BP-04b) can swap
// words later without touching screens. BP-02 only ships the dictionary + term().
describe("term dictionary (UI_COPY rule 10)", () => {
  it("returns the default word for a key and the plain word in plain mode", () => {
    expect(term("sequence")).toBe("sequence");
    expect(term("sequence", "plain")).toBe("follow-up emails");
    expect(term("cap", "plain")).toBe("daily limit");
    expect(term("trigger", "plain")).toBe("recent news");
    expect(term("segment", "plain")).toBe("customer type");
    expect(term("pipeline", "plain")).toBe("deals");
  });

  it("has a default and a plain word for every key", () => {
    for (const key of Object.keys(DEFAULT_TERMS) as (keyof typeof DEFAULT_TERMS)[]) {
      expect(DEFAULT_TERMS[key].length).toBeGreaterThan(0);
      expect(PLAIN_TERMS[key].length).toBeGreaterThan(0);
    }
  });
});
