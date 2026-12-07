// AI-27: a parallel fan-out sent all at once cannot share the prompt cache (every request
// writes it). fanOut sends the first request, waits for it, then fans out the rest, so a
// fan-out of N gets at least N-1 cache reads. The fake below models Anthropic's cache: a prefix
// is readable only after the request that wrote it has finished.
import { describe, expect, it } from "vitest";
import { fanOut } from "@/lib/cost/fanout";

function cacheModel() {
  const written = new Set<string>();
  let reads = 0;
  let writes = 0;
  async function call(prefix: string): Promise<"read" | "write"> {
    const hit = written.has(prefix);
    if (hit) reads++;
    else writes++;
    await new Promise((r) => setTimeout(r, 1));
    written.add(prefix); // available only once the writing request completes
    return hit ? "read" : "write";
  }
  return { call, reads: () => reads, writes: () => writes };
}

describe("AI-27 fan-out warms the cache first", () => {
  it("N = 8 extractions get N-1 cache reads", async () => {
    const cache = cacheModel();
    const out = await fanOut(Array.from({ length: 8 }, (_, i) => i), () => cache.call("rubric-v1"));
    expect(out).toHaveLength(8);
    expect(cache.reads()).toBeGreaterThanOrEqual(7);
    expect(cache.writes()).toBe(1);
  });

  it("results keep the input order", async () => {
    const out = await fanOut([3, 1, 2], async (n) => n * 10);
    expect(out).toEqual([30, 10, 20]);
  });

  it("an empty list makes no calls", async () => {
    let n = 0;
    expect(await fanOut([], async () => n++)).toEqual([]);
    expect(n).toBe(0);
  });
});
