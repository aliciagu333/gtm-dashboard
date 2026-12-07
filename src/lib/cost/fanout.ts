/**
 * Fan-out that shares the prompt cache, and one pacer per job kind (BP-03d, bugs AI-27/AI-17).
 *
 * AI-27: N requests sent at the same moment all miss the cache and all pay a cache write. fanOut
 * sends the first item alone and waits for it to finish (its cache write is then readable), and
 * only then runs the rest in parallel, so a fan-out of N gets N-1 cache reads. Order is kept.
 *
 * AI-17: each job kind gets its own pacer, so a large research batch cannot starve reply triage,
 * and dispatch is spread out (even spacing, jittered start) under the per-minute limit.
 */
import { Pacer } from "../ai/pacer";

export async function fanOut<T, R>(items: T[], fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  if (items.length === 0) return [];
  const first = await fn(items[0], 0);
  const rest = await Promise.all(items.slice(1).map((item, i) => fn(item, i + 1)));
  return [first, ...rest];
}

/** Our defaults (L): a new key's low tier allows about 50 requests a minute; 2 in flight. */
export const KIND_LIMITS: Record<string, { rpm: number; concurrency: number }> = {
  discovery: { rpm: 20, concurrency: 1 },
  research: { rpm: 30, concurrency: 2 },
  drafting: { rpm: 20, concurrency: 2 },
  triage: { rpm: 20, concurrency: 1 },
  optout: { rpm: 10, concurrency: 1 },
  meeting_kit: { rpm: 10, concurrency: 1 },
};

const pacers = new Map<string, Pacer>();

/** The one pacer for a job kind (created once, then shared by every call of that kind). */
export function pacerForKind(
  kind: string,
  deps: { nowMs: () => number; sleep: (ms: number) => Promise<void>; random?: () => number },
): Pacer {
  let p = pacers.get(kind);
  if (!p) {
    const limit = KIND_LIMITS[kind] ?? { rpm: 10, concurrency: 1 };
    p = new Pacer({ ...limit, nowMs: deps.nowMs, sleep: deps.sleep, jitterMs: 1000, random: deps.random });
    pacers.set(kind, p);
  }
  return p;
}
