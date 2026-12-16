// CC-04 re-test (home BP-12a): the health guard is a rule over the whole domain, not literals for
// the visible tests. Properties over random counts (fast-check, 10k runs) restate GC-E1/GC-E2.
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { bounceAction, complaintAction, optOutAction } from "@/lib/health/guard";

describe("CC-04 health rules hold for every input (BP-13 re-test)", () => {
  it("bounce: pause iff (≥50 sends and >2%) or ≥3 hard in 24 h; alert iff not paused and ≥1%", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5000 }), fc.integer({ min: 0, max: 200 }), fc.integer({ min: 0, max: 10 }), (sends, b, h) => {
        const bounces = Math.min(b, sends);
        const hard = Math.min(h, bounces);
        const pause = (sends >= 50 && bounces * 100 > 2 * sends) || hard >= 3;
        const alert = !pause && sends > 0 && bounces * 100 >= sends;
        expect(bounceAction({ sends7d: sends, bounces7d: bounces, hardBounces24h: hard })).toBe(pause ? "pause" : alert ? "alert" : "none");
      }),
      { numRuns: 10_000 },
    );
  });
  it("complaints: ≥100 sends use the rate (0.1% pause, 0.3% halt); below, 2 in 7 days pause", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5000 }), fc.integer({ min: 0, max: 30 }), fc.integer({ min: 0, max: 30 }), (sends, s30, s7) => {
        const spam30 = Math.min(s30, sends);
        const spam7 = Math.min(s7, spam30);
        let want: string;
        if (sends >= 100) want = spam30 * 1000 >= 3 * sends ? "halt_domain" : spam30 * 1000 >= sends ? "pause_mailbox" : "none";
        else want = spam7 >= 2 ? "pause_mailbox" : "none";
        expect(complaintAction({ sends30d: sends, spamLike30d: spam30, spamLike7d: spam7 }).action).toBe(want);
      }),
      { numRuns: 10_000 },
    );
  });
  it("opt-outs only ever alert, never pause", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 5000 }), fc.integer({ min: 0, max: 500 }), (sends, o) => {
        const optOuts = Math.min(o, sends);
        const want = sends >= 100 && optOuts * 100 > 5 * sends ? "alert" : "none";
        expect(optOutAction({ sends, optOuts })).toBe(want);
      }),
      { numRuns: 10_000 },
    );
  });
});
