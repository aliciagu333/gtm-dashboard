// CC-04 (home BP-12a): no hard-coded ramp. The cap function is checked over its whole domain
// with fast-check (10,000 runs), not only at the values the acceptance tests name.
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { rampCap, reservePure, type CapState } from "@/lib/send/caps";

describe("CC-04 the ramp holds over the full domain", () => {
  it("rampCap(cleanDays) = min(30, 10 + 5·floor(cleanDays/3)) for every cleanDays (10k runs)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100_000 }), (d) => rampCap(d) === Math.min(30, 10 + 5 * Math.floor(d / 3))),
      { numRuns: 10_000 },
    );
  });

  it("the ramp never goes down as clean days grow, and never passes 30 (10k runs)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 10_000 }), fc.integer({ min: 0, max: 10_000 }), (a, b) => {
        const [lo, hi] = a <= b ? [a, b] : [b, a];
        return rampCap(lo) <= rampCap(hi) && rampCap(hi) <= 30 && rampCap(lo) >= 10;
      }),
      { numRuns: 10_000 },
    );
  });

  it("a reservation is granted exactly when the mailbox and its domain both have room (10k runs)", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 30 }), fc.integer({ min: 0, max: 31 }), fc.integer({ min: 0, max: 30 }), fc.integer({ min: 0, max: 31 }), (mc, mn, dc, dn) => {
        const state: CapState = { mailboxes: { m: { domain: "d", cap: mc, count: Math.min(mn, mc) } }, domains: { d: { cap: dc, count: Math.min(dn, dc) } } };
        const r = reservePure(state, "m");
        const room = state.mailboxes.m.count < mc && state.domains.d.count < dc;
        return r.ok === room;
      }),
      { numRuns: 10_000 },
    );
    expect(rampCap(0)).toBe(10);
  });
});
