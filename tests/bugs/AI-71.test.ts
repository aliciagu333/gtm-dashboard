// AI-71: one retry layer with backoff + jitter that honours retry-after and never exceeds
// 3 attempts; per-founder concurrency of 2.
import { describe, expect, it } from "vitest";
import { withRetry, MAX_ATTEMPTS } from "@/lib/ai/retry";
import { Pacer } from "@/lib/ai/pacer";

describe("AI-71 retry honours retry-after and caps attempts; concurrency <= 2", () => {
  it("pauses for retry-after and stops at MAX_ATTEMPTS", async () => {
    const waited: number[] = [];
    const out = await withRetry(
      async () => ({ ok: false as const, error: { kind: "rate_limit" as const, retryable: true, retryAfterMs: 5000, message: "slow" } }),
      { nowMs: () => 0, sleep: async (ms: number) => { waited.push(ms); }, jitter: () => 0 },
    );
    expect(out.gaveUp).toBe(true);
    expect(out.attempts).toBe(MAX_ATTEMPTS);
    expect(waited.every((w) => w === 5000)).toBe(true);
  });

  it("the pacer admits at most 2 in flight", async () => {
    let inFlight = 0;
    let peak = 0;
    let clock = 0;
    const pacer = new Pacer({ rpm: 600, concurrency: 2, nowMs: () => clock, sleep: async (ms: number) => { clock += ms; } });
    await Promise.all(
      Array.from({ length: 5 }, () =>
        pacer.run(async () => {
          inFlight++;
          peak = Math.max(peak, inFlight);
          await Promise.resolve();
          inFlight--;
        }),
      ),
    );
    expect(peak).toBeLessThanOrEqual(2);
  });
});
