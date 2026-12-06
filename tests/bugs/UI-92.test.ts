import { describe, expect, it } from "vitest";
import { BUDGETS, withinBudget } from "@/lib/ui/perf-budgets";

// UI-92: performance budgets exist and are enforced (the perf rung of verify:full runs
// them on the production build with seeded volume).
describe("UI-92 performance budgets", () => {
  it("documents LCP, INP and JS budgets", () => {
    expect(BUDGETS.lcpMs).toBe(2500);
    expect(BUDGETS.inpMs).toBe(200);
    expect(BUDGETS.jsKbGzip).toBe(200);
  });
  it("rejects metrics over any budget", () => {
    expect(withinBudget({ lcpMs: 4000, inpMs: 50, jsKbGzip: 50 }).ok).toBe(false);
  });
});
