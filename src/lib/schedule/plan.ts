/**
 * The pure send planner (GC-B5, JOB-33, AI-17): one mailbox's sends spread at random inside each
 * recipient's working window, at least MIN_GAP_MS apart, never more than `cap` in any 24 hours,
 * never before an item's earliest time. Deterministic for a seed, so a plan can be replayed.
 */
import { DEFAULT_WEEKEND, inWindow, nextWindowStart } from "./window";

export const MIN_GAP_MS = 2 * 60_000;
/** Random extra wait added to each send on top of the window start (human-looking spacing). */
export const JITTER_MS = 20 * 60_000;
/** A send that cannot fit inside this horizon is left for the next plan (never forced). */
export const HORIZON_MS = 45 * 24 * 60 * 60_000;
const DAY = 24 * 60 * 60_000;

export interface PlanItem {
  id: string;
  zone: string;
  weekend?: readonly number[];
  earliestMs: number;
}

export interface PlanInput {
  items: readonly PlanItem[];
  nowMs: number;
  /** Most sends of this mailbox in any 24 hours. */
  cap: number;
  minGapMs: number;
  seed: number;
  /** Sends of the same mailbox already planned (they count toward the gap and the cap). */
  taken?: readonly number[];
}

/** mulberry32: a small seeded generator (deterministic plans, no Math.random in tests). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function insertSorted(arr: number[], v: number): void {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (arr[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  arr.splice(lo, 0, v);
}

/** The earliest time ≥ t that keeps the gap and the rolling 24 h cap, or t itself. */
function conflictFree(t: number, times: readonly number[], cap: number, gap: number): number {
  for (const s of times) if (Math.abs(t - s) < gap) return s + gap;
  // Any 24 h window [s, s + DAY) containing t must hold fewer than `cap` other sends.
  const inRange = times.filter((s) => s > t - DAY && s < t + DAY);
  const starts = [...inRange.filter((s) => s <= t), t];
  for (const s of starts) {
    const n = inRange.filter((x) => x >= s && x < s + DAY).length;
    if (n >= cap) return Math.max(s + DAY, t + 1);
  }
  return t;
}

export function planSchedule(input: PlanInput): Array<{ id: string; atMs: number }> {
  const rnd = seededRandom(input.seed);
  const gap = Math.max(input.minGapMs, MIN_GAP_MS);
  const cap = Math.max(0, Math.floor(input.cap));
  const times = [...(input.taken ?? [])].sort((a, b) => a - b);
  const out: Array<{ id: string; atMs: number }> = [];
  if (cap === 0) return out;
  const items = [...input.items].sort((a, b) => a.earliestMs - b.earliestMs || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const it of items) {
    const weekend = it.weekend ?? DEFAULT_WEEKEND;
    const from = Math.max(it.earliestMs, input.nowMs);
    let t = nextWindowStart(from, it.zone, weekend) + Math.floor(rnd() * JITTER_MS);
    let placed = false;
    for (let guard = 0; guard < 2000 && t - from <= HORIZON_MS; guard++) {
      if (!inWindow(t, it.zone, weekend)) {
        t = nextWindowStart(t, it.zone, weekend) + Math.floor(rnd() * JITTER_MS);
        continue;
      }
      const next = conflictFree(t, times, cap, gap);
      if (next === t) {
        placed = true;
        break;
      }
      t = next + Math.floor(rnd() * 30_000);
    }
    if (!placed) continue;
    insertSorted(times, t);
    out.push({ id: it.id, atMs: t });
  }
  return out;
}
