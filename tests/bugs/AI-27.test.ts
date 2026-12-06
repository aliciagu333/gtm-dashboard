// AI-27: a parallel fan-out sent at the same instant can't share the prompt cache (every
// request writes the cache). fanOut sends the first request, waits for it to finish warming the
// cache, THEN fans the rest out — so the fan-out of N yields at least N-1 cache reads.
import { describe, expect, it } from "vitest";
import { fanOut } from "@/lib/ai/fanout";

describe("AI-27 fan-out warms the cache once, then shares it", () => {
  it("the fan-out of N has >= N-1 cache reads", async () => {
    let cacheWarm = false;
    let cacheReads = 0;
    const makeCall = () => async () => {
      if (cacheWarm) cacheReads++;
      else cacheWarm = true; // the first call to run warms the cache
      return { ok: true };
    };
    const n = 6;
    const results = await fanOut({
      first: makeCall(),
      rest: Array.from({ length: n - 1 }, () => makeCall()),
    });
    expect(results).toHaveLength(n);
    expect(cacheReads).toBeGreaterThanOrEqual(n - 1);
  });

  it("the first call resolves before any of the rest start", async () => {
    const order: string[] = [];
    let firstDone = false;
    await fanOut({
      first: async () => {
        await Promise.resolve();
        firstDone = true;
        order.push("first");
        return 0;
      },
      rest: [
        async () => {
          order.push(firstDone ? "rest-after" : "rest-before");
          return 1;
        },
      ],
    });
    expect(order).toEqual(["first", "rest-after"]);
  });
});
