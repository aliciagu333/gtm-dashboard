// AI-18: per-minute limits are paced at RPM/60 per second — no more than ceil(RPM/60)
// starts in any 1s window.
import { describe, expect, it } from "vitest";
import { Pacer } from "@/lib/ai/pacer";

describe("AI-18 the pacer spreads RPM across seconds", () => {
  it("never starts more than ceil(RPM/60) in any 1s window", async () => {
    let clock = 0;
    const nowMs = () => clock;
    // sleep advances the fake clock
    const sleep = async (ms: number) => {
      clock += ms;
    };
    const rpm = 120; // ceil(120/60) = 2 starts/sec
    const pacer = new Pacer({ rpm, concurrency: 10, nowMs, sleep });
    const starts: number[] = [];
    for (let i = 0; i < 8; i++) {
      await pacer.run(async () => {
        starts.push(clock);
      });
    }
    // For every start, count starts within the preceding 1000ms window.
    for (const t of starts) {
      const inWindow = starts.filter((s) => s > t - 1000 && s <= t).length;
      expect(inWindow).toBeLessThanOrEqual(Math.ceil(rpm / 60));
    }
  });
});
