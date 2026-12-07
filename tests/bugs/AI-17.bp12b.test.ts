// AI-17 re-test for BP-12b (home BP-03d): a big batch is spread out, never fired at once: 200
// approvals planned never put more than one send in any minute.
import { describe, it, expect, afterEach } from "vitest";
import { at } from "../support/sched";
import { planSchedule, MIN_GAP_MS } from "@/lib/schedule/scheduler";

describe("AI-17 sends are spread", () => {
  it("200 items: at most 1 send in any 60 seconds", () => {
    const now = at("America/New_York", 2026, 12, 8, 7);
    const plan = planSchedule({ items: Array.from({ length: 200 }, (_, i) => ({ id: `s${i}`, zone: "America/New_York", earliestMs: now })), nowMs: now, cap: 30, minGapMs: MIN_GAP_MS, seed: 9 });
    const t = plan.map((p) => p.atMs).sort((a, b) => a - b);
    expect(MIN_GAP_MS).toBeGreaterThanOrEqual(60_000);
    for (let k = 1; k < t.length; k++) expect(t[k] - t[k - 1]).toBeGreaterThanOrEqual(60_000);
    expect(t.length).toBeGreaterThan(0);
  });
});
