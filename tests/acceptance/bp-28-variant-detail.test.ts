// BP-28 acceptance (tests-first, tests-ahead draft): variant detail view (F-S7-08, D614). n,
// posterior mean and 90% range, segment, from the same stats function the digest and BP-19 use;
// under 20 trials counts and "Too early to tell"; no point percentage under 100.
//
// Module API these tests fix:
//   @/lib/learning/variant-detail
//     variantDetail(db, ws, { variantId, segmentId, nowMs })
//       -> { variantId, segment, n, events, mean, low90, high90, display: "too_early" | "counts_range" | "percent_range",
//            pointPct: number | null, text: string }
// Upstream (BP-19): posteriorSummary and lastWeekDigest through tests/support/learning-seams.ts.
import { describe, it, expect, afterEach } from "vitest";
import fc from "fast-check";
import { openMemoryDb, type Db } from "../support/db";
import { DAY, T_FRI, seedVariantOutcomes, wsOf } from "../support/learning";
import { lastWeekDigest, posteriorSummary } from "../support/learning-seams";
import { variantDetail } from "@/lib/learning/variant-detail";

let db: Db | null = null;
afterEach(async () => {
  await db?.close();
  db = null;
});

describe("BP-28 variant detail (F-S7-08)", () => {
  // @spec: prompts/BP-28-learning-extras.md "Given a variant Then its detail matches the digest numbers from the same function, and a variant with no data says \"Too early to tell\" (F-S7-08)."
  it("detail numbers equal the Last week digest and BP-19's posteriorSummary for the same counts", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    await seedVariantOutcomes(d, ws, { variantId: "B", segmentId: "finance-20-50", trials: 41, positives: 6, atMs: T_FRI - 2 * DAY });
    const detail = await variantDetail(d, ws, { variantId: "B", segmentId: "finance-20-50", nowMs: T_FRI });
    const digest = await lastWeekDigest(d, ws, { nowMs: T_FRI });
    const row = digest.variants.find((v: { variantId: string }) => v.variantId === "B");
    expect(row).toBeTruthy();
    for (const k of ["n", "events", "mean", "low90", "high90"] as const) expect(detail[k]).toBe(row[k]);
    const s = posteriorSummary({ trials: 41, events: 6 });
    expect(detail).toMatchObject({ n: 41, events: 6, mean: s.mean, low90: s.low90, high90: s.high90, display: "counts_range" });
    expect(detail.segment).toMatch(/finance/i);
    expect(detail.low90).toBeLessThan(detail.mean);
    expect(detail.mean).toBeLessThan(detail.high90);
  });

  // @spec: prompts/BP-28-learning-extras.md "fewer than 20 trials shows counts and \"Too early to tell\", no point percentage under 100."
  it("a variant with no data, and one with 19 trials, say Too early to tell with counts and no percentage", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    const none = await variantDetail(d, ws, { variantId: "C", segmentId: "finance-20-50", nowMs: T_FRI });
    expect(none).toMatchObject({ n: 0, events: 0, display: "too_early", pointPct: null });
    expect(none.text).toMatch(/Too early to tell/);
    expect(none.text).not.toMatch(/%/);
    expect(none.text).not.toMatch(/NaN|undefined/);
    await seedVariantOutcomes(d, ws, { variantId: "A", segmentId: "finance-20-50", trials: 19, positives: 3, atMs: T_FRI - DAY });
    const early = await variantDetail(d, ws, { variantId: "A", segmentId: "finance-20-50", nowMs: T_FRI });
    expect(early).toMatchObject({ n: 19, events: 3, display: "too_early", pointPct: null });
    expect(early.text).toMatch(/3 of 19/);
    expect(early.text).toMatch(/Too early to tell/);
    expect(early.text).not.toMatch(/%/);
  });

  // @spec: docs/spec/LEARNING.md "20–99: counts + range, no point %"
  it("20 trials (5 events) shows counts and range with no point %; 100 shows the % with its range", async () => {
    const d = (db = await openMemoryDb());
    const ws = await wsOf(d);
    await seedVariantOutcomes(d, ws, { variantId: "A", segmentId: "seg", trials: 20, positives: 5, atMs: T_FRI - DAY });
    await seedVariantOutcomes(d, ws, { variantId: "B", segmentId: "seg", trials: 100, positives: 6, atMs: T_FRI - DAY });
    const twenty = await variantDetail(d, ws, { variantId: "A", segmentId: "seg", nowMs: T_FRI });
    expect(twenty).toMatchObject({ n: 20, display: "counts_range", pointPct: null });
    expect(twenty.text).toMatch(/5 of 20/);
    const hundred = await variantDetail(d, ws, { variantId: "B", segmentId: "seg", nowMs: T_FRI });
    expect(hundred.display).toBe("percent_range");
    expect(hundred.pointPct).not.toBeNull();
    expect(hundred.text).toMatch(/%/);
    expect(hundred.text).toMatch(/6 of 100/);
  });

  // @spec: docs/design/FEATURES.md "Display matches the rule at n = 19, 20, 99, 100"
  it("property: the display tier follows n alone and agrees with BP-19's function (n < 20 / 20–99 / ≥ 100)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 400 }), fc.integer({ min: 0, max: 400 }), (n, e) => {
        const events = Math.min(e, n);
        const s = posteriorSummary({ trials: n, events });
        const want = n < 20 || events < 5 ? "too_early" : n < 100 ? "counts_range" : "percent_range";
        return s.display === want;
      }),
      { seed: 2031, numRuns: 300 },
    );
  });
});
