// JOB-33 (home BP-12b): random spacing never breaks the window or the minimum gap: 30 slots in
// one day all land inside the window and at least MIN_GAP_MS apart.
import { describe, it, expect, afterEach } from "vitest";
import { at, inDefaultWindow } from "../support/sched";
import { planSchedule, MIN_GAP_MS } from "@/lib/schedule/scheduler";

describe("JOB-33 spacing keeps the rules", () => {
  it("30 slots: all inside 08:00–18:00 and at least the minimum gap apart, for many seeds", () => {
    for (let seed = 0; seed < 50; seed++) {
      const now = at("Europe/London", 2026, 12, 8, 7);
      const plan = planSchedule({ items: Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, zone: "Europe/London", earliestMs: now })), nowMs: now, cap: 30, minGapMs: MIN_GAP_MS, seed });
      const t = plan.map((p) => p.atMs).sort((a, b) => a - b);
      expect(t.length).toBe(30);
      for (const x of t) expect(inDefaultWindow(x, "Europe/London")).toBe(true);
      for (let k = 1; k < t.length; k++) expect(t[k] - t[k - 1]).toBeGreaterThanOrEqual(MIN_GAP_MS);
    }
  });
});
