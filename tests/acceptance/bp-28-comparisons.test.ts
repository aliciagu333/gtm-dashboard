// BP-28 acceptance (tests-first, tests-ahead draft): three-state comparisons (F-S7-04, LEARNING §3,
// D611). Thresholds: ahead when P(B>A) ≥ 0.90, behind when ≤ 0.10, otherwise no clear difference,
// and only with ≥ 40 trials per arm; under 20 per arm "Too early to tell"; 20–39 "no clear
// difference" with counts.
//
// Module API these tests fix:
//   @/lib/learning/compare  COMPARISON_THRESHOLDS = { ahead: 0.9, behind: 0.1, minPerArm: 40, tooEarlyBelow: 20 }
//                           comparisonState({ pBBeatsA, nA, nB }) -> "ahead" | "no_clear_difference" | "behind" | "too_early"
//                           comparisonText({ pBBeatsA, nA, nB, eventsA, eventsB }) -> plain words shown on screen
//                           compareArms(a: { trials, events }, b: { trials, events }, { seed, draws? })
//                             -> { pBBeatsA, state, nA, nB }   (P from seeded Beta-Binomial posterior draws)
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { COMPARISON_THRESHOLDS, comparisonState, comparisonText, compareArms } from "@/lib/learning/compare";

const S = (pBBeatsA: number, nA: number, nB = nA) => comparisonState({ pBBeatsA, nA, nB });

describe("BP-28 comparison thresholds (F-S7-04, D611)", () => {
  // @spec: prompts/BP-28-learning-extras.md "Boundaries 0.899 / 0.90 / 0.101 / 0.10 are tested."
  it("at 40 per arm: 0.90 is ahead, 0.899 is not; 0.10 is behind, 0.101 is not", () => {
    expect(S(0.9, 40)).toBe("ahead");
    expect(S(0.899, 40)).toBe("no_clear_difference");
    expect(S(0.1, 40)).toBe("behind");
    expect(S(0.101, 40)).toBe("no_clear_difference");
    expect(S(0.5, 40)).toBe("no_clear_difference");
    expect(S(0.999, 400)).toBe("ahead");
    expect(S(0.001, 400)).toBe("behind");
  });

  // @spec: prompts/BP-28-learning-extras.md "Given P(B>A) values on each side of 0.90 and 0.10, and arms of 19, 20, 39 and 40 trials Then states read ahead / no clear difference / behind / Too early accordingly (F-S7-04)."
  it("arms of 19, 20, 39 and 40 trials: too early / no clear difference / no clear difference / decided", () => {
    for (const p of [0.95, 0.05, 0.5]) expect(S(p, 19)).toBe("too_early");
    for (const p of [0.95, 0.05, 0.5]) expect(S(p, 20)).toBe("no_clear_difference");
    for (const p of [0.95, 0.05, 0.5]) expect(S(p, 39)).toBe("no_clear_difference");
    expect(S(0.95, 40)).toBe("ahead");
    expect(S(0.05, 40)).toBe("behind");
    expect(S(0.5, 40)).toBe("no_clear_difference");
  });

  // @spec: docs/spec/LEARNING.md "**Directional:** P ≥ 0.90, at least 40 per arm"
  it("the smaller arm decides: 40 vs 39 is not enough, 19 vs 400 is too early", () => {
    expect(S(0.97, 40, 39)).toBe("no_clear_difference");
    expect(S(0.03, 39, 40)).toBe("no_clear_difference");
    expect(S(0.97, 19, 400)).toBe("too_early");
    expect(S(0.97, 400, 19)).toBe("too_early");
    expect(S(0.97, 40, 40)).toBe("ahead");
  });

  // @spec: docs/DECISIONS.md "ahead when P(B>A) ≥ 0.90, behind when ≤ 0.10, otherwise no clear difference, only with 40 or more trials per arm"
  it("the thresholds are constants from LEARNING §3 and LG-5 (0.90, 0.10, 40, 20)", () => {
    expect(COMPARISON_THRESHOLDS).toMatchObject({ ahead: 0.9, behind: 0.1, minPerArm: 40, tooEarlyBelow: 20 });
  });

  // @spec: docs/spec/LEARNING.md "**Comparisons:** P(B>A) from posterior draws, shown as one of three states: ahead / no clear difference / behind."
  it("property: with ≥ 40 per arm the state is exactly the P(B>A) band; below 20 it is always too early", () => {
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.integer({ min: 40, max: 5000 }), fc.integer({ min: 40, max: 5000 }), (p, nA, nB) => {
        const want = p >= 0.9 ? "ahead" : p <= 0.1 ? "behind" : "no_clear_difference";
        return comparisonState({ pBBeatsA: p, nA, nB }) === want;
      }),
      { seed: 2028, numRuns: 300 },
    );
    fc.assert(
      fc.property(fc.double({ min: 0, max: 1, noNaN: true }), fc.integer({ min: 0, max: 19 }), fc.integer({ min: 0, max: 5000 }), (p, small, other) =>
        comparisonState({ pBBeatsA: p, nA: small, nB: other }) === "too_early" && comparisonState({ pBBeatsA: p, nA: other, nB: small }) === "too_early",
      ),
      { seed: 2029, numRuns: 300 },
    );
  });
});

describe("BP-28 comparison words on screen (F-S7-04, LEARNING §3)", () => {
  // @spec: prompts/BP-28-learning-extras.md "below 20 trials per arm \"Too early to tell\", 20–39 \"no clear difference\" with counts"
  it("too early says so; 20–39 says no clear difference with both counts; no percentage under 20", () => {
    const early = comparisonText({ pBBeatsA: 0.97, nA: 19, nB: 19, eventsA: 1, eventsB: 4 });
    expect(early).toMatch(/Too early to tell/);
    expect(early).not.toMatch(/%/);
    const mid = comparisonText({ pBBeatsA: 0.97, nA: 30, nB: 31, eventsA: 1, eventsB: 5 });
    expect(mid).toMatch(/no clear difference/i);
    expect(mid).toMatch(/\b1\b.*\b30\b/);
    expect(mid).toMatch(/\b5\b.*\b31\b/);
    expect(comparisonText({ pBBeatsA: 0.95, nA: 41, nB: 40, eventsA: 1, eventsB: 6 })).toMatch(/ahead/i);
    expect(comparisonText({ pBBeatsA: 0.05, nA: 41, nB: 40, eventsA: 6, eventsB: 1 })).toMatch(/behind/i);
  });
});

describe("BP-28 P(B>A) from seeded posterior draws (LEARNING §3)", () => {
  // @spec: docs/spec/LEARNING.md "**Model:** Beta-Binomial. The prior is the benchmark at weak strength (20–30 pseudo-trials)"
  it("deterministic per seed; a big gap at 60 per arm is ahead, identical arms are no clear difference, swapping arms mirrors P", () => {
    const a = { trials: 60, events: 1 };
    const b = { trials: 60, events: 9 };
    const r1 = compareArms(a, b, { seed: 7 });
    const r2 = compareArms(a, b, { seed: 7 });
    expect(r1.pBBeatsA).toBe(r2.pBBeatsA);
    expect(r1.state).toBe("ahead");
    expect(r1).toMatchObject({ nA: 60, nB: 60 });
    const swapped = compareArms(b, a, { seed: 7 });
    expect(swapped.state).toBe("behind");
    expect(Math.abs(swapped.pBBeatsA - (1 - r1.pBBeatsA))).toBeLessThan(0.03);
    expect(compareArms({ trials: 60, events: 4 }, { trials: 60, events: 4 }, { seed: 7 }).state).toBe("no_clear_difference");
    // the same big gap with 19 per arm is too early, never "ahead"
    expect(compareArms({ trials: 19, events: 0 }, { trials: 19, events: 9 }, { seed: 7 }).state).toBe("too_early");
  });

  // @spec: docs/spec/LEARNING.md "**Comparisons:** P(B>A) from posterior draws"
  it("property: P is a probability, and the larger observed rate never comes out behind (≥ 40 per arm)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 40, max: 300 }), fc.integer({ min: 0, max: 40 }), fc.integer({ min: 0, max: 40 }), (n, ea, eb) => {
        const r = compareArms({ trials: n, events: Math.min(ea, n) }, { trials: n, events: Math.min(eb, n) }, { seed: 11, draws: 4000 });
        if (r.pBBeatsA < 0 || r.pBBeatsA > 1) return false;
        if (Math.min(eb, n) > Math.min(ea, n) && r.state === "behind") return false;
        if (Math.min(ea, n) > Math.min(eb, n) && r.state === "ahead") return false;
        return true;
      }),
      { seed: 2030, numRuns: 40 },
    );
  });
});
