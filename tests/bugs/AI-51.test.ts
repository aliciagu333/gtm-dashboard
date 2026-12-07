// AI-51: position bias in pairwise judges. Both orders are judged and only consistent wins
// count, so identical drafts win about half the time whatever the judge's first-position bias.
import { describe, it, expect } from "vitest";
import { pairwiseCompare } from "@/lib/evals/pairwise";

/** Deterministic PRNG (mulberry32) so the test never flakes. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("AI-51 pairwise judges hold with A and B swapped", () => {
  it("identical A and B: the win rate is 50% ±5% across swaps, even with a judge biased 70/30 to the first slot", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Given identical A and B, then the win rate is 50% ±5% across swaps"
    const draw = rng(20261207);
    const biased = async () => (draw() < 0.7 ? "first" : "second") as "first" | "second";
    let a = 0;
    let b = 0;
    let tie = 0;
    const N = 2000;
    for (let i = 0; i < N; i++) {
      const r = await pairwiseCompare(biased, "Same draft text.", "Same draft text.");
      if (r === "A") a++;
      else if (r === "B") b++;
      else tie++;
    }
    expect(a + b + tie).toBe(N);
    const winRate = (a + tie / 2) / N;
    expect(winRate).toBeGreaterThanOrEqual(0.45);
    expect(winRate).toBeLessThanOrEqual(0.55);
  });

  it("a judge that only ever picks the first slot never produces a win", async () => {
    // @spec: docs/spec/BUG_PREVENTION.md "Evaluate both orders and count only consistent wins"
    const first = async () => "first" as const;
    for (const [x, y] of [["a", "b"], ["long draft", "x"]]) expect(await pairwiseCompare(first, x, y)).toBe("tie");
  });
});
