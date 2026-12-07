// AI-08 (home BP-05a): enum casing from the model is normalised in code, never trusted.
// Property test: every criterion state and tier, lower- or upper-cased, parses to the canonical value.
// Module API fixed here: @/lib/research/schemas JudgeOutputSchema (zod), CRITERION_STATES, TIERS, parseTier.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { JudgeOutputSchema, TIERS, CRITERION_STATES, parseTier } from "@/lib/research/schemas";

describe("AI-08 enum casing is normalised", () => {
  it("criterion states parse case-insensitively to the canonical value", () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-08 proof test
    expect([...CRITERION_STATES]).toEqual(["met", "not_met", "unknown"]);
    fc.assert(
      fc.property(fc.constantFrom(...CRITERION_STATES), fc.boolean(), (v, upper) => {
        const raw = upper ? v.toUpperCase() : v.toLowerCase();
        const results = Array.from({ length: 10 }, (_, i) => ({ criterion: i + 1, state: raw, card_ids: [] as string[] }));
        const out = JudgeOutputSchema.parse({ results });
        return out.results.every((r: { state: string }) => r.state === v);
      }),
    );
  });

  it("tiers parse case-insensitively to A–D ('Tier a' never undercounts)", () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-08 '"Tier A" as "Tier a"'
    expect([...TIERS]).toEqual(["A", "B", "C", "D"]);
    fc.assert(
      fc.property(fc.constantFrom(...TIERS), fc.boolean(), (t, upper) => {
        const raw = upper ? t.toUpperCase() : t.toLowerCase();
        return parseTier(raw) === t && parseTier(` Tier ${raw} `) === t;
      }),
    );
  });

  it("a value that differs by more than case is refused, not guessed", () => {
    // @spec: docs/spec/BUG_PREVENTION.md AI-08 "Never use enums that differ only by case"
    const results = Array.from({ length: 10 }, (_, i) => ({ criterion: i + 1, state: "meets", card_ids: [] as string[] }));
    expect(() => JudgeOutputSchema.parse({ results })).toThrow();
  });
});
