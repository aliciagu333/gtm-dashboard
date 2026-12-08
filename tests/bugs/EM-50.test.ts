// EM-50 (BP-13): no Postmaster data in the browser (GC-E2 §0); complaints come from the app's own
// spam-like-reply signal, and too few sends is "unknown" (null), never read as 0%.
import { describe, expect, it } from "vitest";
import { complaintAction } from "@/lib/health/guard";

describe("EM-50 no complaint data is never 0%", () => {
  it("under 100 sends in 30 days the rate is null (unknown) and the proxy is the source", () => {
    const r = complaintAction({ sends30d: 40, spamLike30d: 0, spamLike7d: 0 });
    expect(r.rate).toBeNull();
    expect(r.source).toBe("proxy");
    expect(r.action).toBe("none");
  });
  it("with 0 sends the rate is unknown, not 0", () => {
    expect(complaintAction({ sends30d: 0, spamLike30d: 0, spamLike7d: 0 }).rate).toBeNull();
  });
  it("from 100 sends the rate is a number from spam-like replies", () => {
    expect(complaintAction({ sends30d: 200, spamLike30d: 0, spamLike7d: 0 }).rate).toBe(0);
    expect(complaintAction({ sends30d: 500, spamLike30d: 1, spamLike7d: 0 }).rate).toBeCloseTo(0.2, 5);
  });
});
