// AI-65: runaway agent loops are capped. A reviewer that always rejects makes the writer
// run at most 3 times, then the item is escalated to a human; a repeated output hash stops early.
import { describe, expect, it } from "vitest";
import { LoopGuard } from "@/lib/jobs/loop";

describe("AI-65 loop caps", () => {
  it("caps at the max iterations and escalates to a human", () => {
    const guard = new LoopGuard({ maxIterations: 2 });
    let writerCalls = 0;
    while (guard.next(`out-${writerCalls}`)) {
      writerCalls++;
    }
    // first attempt + up to 2 revisions = 3 writer calls
    expect(writerCalls).toBeLessThanOrEqual(3);
    expect(guard.needsHuman).toBe(true);
  });

  it("stops early when the same output repeats", () => {
    const guard = new LoopGuard({ maxIterations: 5 });
    guard.next("same");
    const again = guard.next("same");
    expect(again).toBe(false);
    expect(guard.needsHuman).toBe(true);
  });
});
