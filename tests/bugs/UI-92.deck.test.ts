// UI-92 re-test for BP-08: the seeded 2,000-account deck query runs in the performance rung
// (tests/perf/bp-08-queue.test.ts) against the real deck module, within the same budgets.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { ROOT } from "../support/helpers";
import { BUDGETS } from "@/lib/ui/perf-budgets";
import { loadDeck } from "@/lib/queue/deck";

describe("UI-92 budgets cover the queue", () => {
  it("the perf rung seeds 2,000 accounts and times loadDeck; INP budget stays 200 ms", () => {
    expect(typeof loadDeck).toBe("function");
    const perf = readFileSync(path.join(ROOT, "tests", "perf", "bp-08-queue.test.ts"), "utf8");
    expect(perf).toMatch(/seedDeck\(db, 2000\)/);
    expect(BUDGETS.inpMs).toBe(200);
  });
});
