// JOB-32 (home BP-12b): weekends are per country: a recipient in a Fri–Sat weekend country is
// never scheduled on a Friday.
import { describe, it, expect, afterEach } from "vitest";
import { at, local, inDefaultWindow } from "../support/sched";
import { planSchedule, MIN_GAP_MS } from "@/lib/schedule/scheduler";
import { weekendFor } from "@/lib/schedule/window";

describe("JOB-32 Fri–Sat weekends", () => {
  it("20 Riyadh items planned from a Thursday: none on Friday or Saturday", () => {
    const from = at("Asia/Riyadh", 2026, 12, 10, 16); // Thursday
    const plan = planSchedule({
      items: Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, zone: "Asia/Riyadh", weekend: weekendFor("SA"), earliestMs: from })),
      nowMs: from,
      cap: 30,
      minGapMs: MIN_GAP_MS,
      seed: 3,
    });
    expect(plan.length).toBe(20);
    for (const p of plan) expect([5, 6]).not.toContain(local(p.atMs, "Asia/Riyadh").weekday);
    for (const p of plan) expect(inDefaultWindow(p.atMs, "Asia/Riyadh", [5, 6])).toBe(true);
  });
});
