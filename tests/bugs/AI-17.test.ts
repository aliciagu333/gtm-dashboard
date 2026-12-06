// AI-17: a large research batch must not fire every request at once (ramp_limit_exceeded). The
// pacer spreads dispatch out so that, in any one-minute window, the number of starts stays at or
// below the configured per-minute limit. Simulated with the injected clock (no real time).
import { describe, expect, it } from "vitest";
import { Pacer } from "@/lib/ai/pacer";

describe("AI-17 ramp: dispatch is paced under the per-minute limit", () => {
  it("200 requests at rpm=60, concurrency=2 never exceed 60 starts in any 60s window", async () => {
    let clock = 0;
    const starts: number[] = [];
    const pacer = new Pacer({
      rpm: 60,
      concurrency: 2,
      nowMs: () => clock,
      sleep: async (ms: number) => {
        clock += ms;
      },
    });
    await Promise.all(
      Array.from({ length: 200 }, () =>
        pacer.run(async () => {
          starts.push(clock);
        }),
      ),
    );
    expect(starts.length).toBe(200);
    // Peak starts in any sliding 60,000 ms window stays <= rpm (60).
    let peak = 0;
    for (const t of starts) {
      const inWindow = starts.filter((s) => s >= t && s < t + 60_000).length;
      peak = Math.max(peak, inWindow);
    }
    expect(peak).toBeLessThanOrEqual(60);
  });
});
