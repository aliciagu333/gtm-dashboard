// EM-49 (BP-13): bounce rates on tiny denominators. 1 of 10 bounced warns but never pauses on the
// rate (GC-E1 needs ≥50 sends in the rolling 7 days); an absolute rule still pauses on 3 hard
// bounces in 24 h. Window: GC-E1's 7 days supersedes the row's 14 (D471).
import { describe, expect, it } from "vitest";
import { bounceAction } from "@/lib/health/guard";

describe("EM-49 bounce rate on tiny denominators", () => {
  it("1 bounce in 10 sends: a warning, no pause", () => {
    expect(bounceAction({ sends7d: 10, bounces7d: 1, hardBounces24h: 0 })).toBe("alert");
  });
  it("3 hard bounces in 24 h pause whatever the denominator; 2 do not", () => {
    expect(bounceAction({ sends7d: 10, bounces7d: 3, hardBounces24h: 3 })).toBe("pause");
    expect(bounceAction({ sends7d: 10, bounces7d: 2, hardBounces24h: 2 })).toBe("alert");
  });
  it("no sends: nothing to rate, nothing fires", () => {
    expect(bounceAction({ sends7d: 0, bounces7d: 0, hardBounces24h: 0 })).toBe("none");
  });
});
