import { describe, expect, it } from "vitest";
import { BUDGETS, withinBudget } from "@/lib/ui/perf-budgets";

// UI-92: performance budgets (LCP <= 2.5s, INP <= 200ms, JS <= 200KB gzip per route).
describe("performance budgets (UI-92)", () => {
  it("defines the documented budgets", () => {
    expect(BUDGETS.lcpMs).toBe(2500);
    expect(BUDGETS.inpMs).toBe(200);
    expect(BUDGETS.jsKbGzip).toBe(200);
  });

  it("passes metrics inside budget and fails any over", () => {
    expect(withinBudget({ lcpMs: 1200, inpMs: 80, jsKbGzip: 120 }).ok).toBe(true);
    const over = withinBudget({ lcpMs: 3000, inpMs: 80, jsKbGzip: 120 });
    expect(over.ok).toBe(false);
    expect(over.over).toContain("lcpMs");
  });
});
