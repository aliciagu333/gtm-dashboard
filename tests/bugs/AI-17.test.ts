// AI-17: a 200-account research batch must not fire every request at once. The pacer spreads
// dispatch (jittered start, even spacing) so peak requests per minute stay at or below the
// configured limit — including limits under 60 rpm — with one limiter per job kind.
import { describe, expect, it } from "vitest";
import { Pacer } from "@/lib/ai/pacer";
import { pacerForKind } from "@/lib/cost/fanout";

function peakPerWindow(starts: number[], windowMs: number): number {
  const s = [...starts].sort((a, b) => a - b);
  let peak = 0;
  let j = 0;
  for (let i = 0; i < s.length; i++) {
    while (s[i] - s[j] >= windowMs) j++;
    peak = Math.max(peak, i - j + 1);
  }
  return peak;
}

/**
 * Virtual time: sleep(ms) resolves when the virtual clock reaches now+ms; timers fire in time
 * order and the clock only moves forward. (D169: the first draft advanced one shared clock by
 * every sleeper's wait, which stacks concurrent waits and records every start at the end.)
 */
async function simulate(rpm: number, n: number, jitterMs = 0): Promise<number[]> {
  let clock = 0;
  const timers: Array<{ at: number; seq: number; resolve: () => void }> = [];
  let seq = 0;
  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  const starts: number[] = [];
  const pacer = new Pacer({
    rpm,
    concurrency: 2,
    nowMs: () => clock,
    sleep: (ms: number) => new Promise<void>((resolve) => timers.push({ at: clock + ms, seq: seq++, resolve })),
    jitterMs,
    random: () => 0.5,
  });
  let done = 0;
  for (let i = 0; i < n; i++) {
    void pacer
      .run(async () => {
        starts.push(clock);
      })
      .then(() => done++);
  }
  while (done < n) {
    await flush();
    if (done >= n) break;
    timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
    const t = timers.shift();
    if (!t) throw new Error("deadlock: work pending but no timer");
    clock = Math.max(clock, t.at);
    t.resolve();
  }
  return starts;
}

describe("AI-17 bulk dispatch is spread out under the rate limit", () => {
  it("200 accounts at 50 rpm: no 60 s window holds more than 50 starts", async () => {
    const starts = await simulate(50, 200);
    expect(starts).toHaveLength(200);
    expect(peakPerWindow(starts, 60_000)).toBeLessThanOrEqual(50);
  });

  it("200 accounts at 120 rpm: no 60 s window holds more than 120 starts", async () => {
    const starts = await simulate(120, 200);
    expect(peakPerWindow(starts, 60_000)).toBeLessThanOrEqual(120);
  });

  it("the first start is jittered, so retries never happen in lockstep", async () => {
    const starts = await simulate(60, 3, 2000);
    expect(Math.min(...starts)).toBeGreaterThan(0);
  });

  it("each job kind has its own limiter", () => {
    const deps = { nowMs: () => 0, sleep: async () => {} };
    expect(pacerForKind("research", deps)).toBe(pacerForKind("research", deps));
    expect(pacerForKind("research", deps)).not.toBe(pacerForKind("triage", deps));
  });
});
